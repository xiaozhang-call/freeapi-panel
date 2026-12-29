#!/usr/bin/env node
// FreeAPI 控制台 —— 本地零依赖服务端
// 只做本机记录、连通性测试与额度追踪；不包含任何自动注册/自动签到逻辑。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.join(__dirname, 'data');
// 测试时可用 PANEL_STATE 指向临时文件，避免动到真实数据
const STATE_FILE = process.env.PANEL_STATE
  ? path.resolve(process.env.PANEL_STATE)
  : path.join(DATA_DIR, 'state.json');
const PROVIDERS_FILE = path.join(DATA_DIR, 'providers.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

const PORT = Number(process.env.PANEL_PORT || 8787);
const HOST = process.env.PANEL_HOST || '127.0.0.1';
// 每次启动生成一次性会话令牌，写进页面；防止其他网页跨站调用本机接口。
const PANEL_TOKEN = crypto.randomBytes(24).toString('hex');

// ---------- 数据层 ----------
function ensureData() {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  if (!fs.existsSync(STATE_FILE)) {
    saveState({ keys: [], checkins: {}, tasks: [], balances: {} });
  }
  try {
    fs.chmodSync(DATA_DIR, 0o700);
    fs.chmodSync(STATE_FILE, 0o600);
  } catch { /* 某些文件系统不支持 chmod，忽略 */ }
}

function loadState() {
  try {
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    const s = JSON.parse(raw);
    return {
      keys: Array.isArray(s.keys) ? s.keys : [],
      checkins: s.checkins && typeof s.checkins === 'object' ? s.checkins : {},
      tasks: Array.isArray(s.tasks) ? s.tasks : [],
      balances: s.balances && typeof s.balances === 'object' ? s.balances : {},
    };
  } catch (e) {
    if (fs.existsSync(STATE_FILE)) {
      // 损坏时备份，避免悄悄丢数据
      try { fs.copyFileSync(STATE_FILE, STATE_FILE + '.broken-' + Date.now()); } catch {}
    }
    return { keys: [], checkins: {}, tasks: [], balances: {} };
  }
}

function saveState(state) {
  fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
  const tmp = STATE_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), { mode: 0o600 });
  fs.renameSync(tmp, STATE_FILE);
  try { fs.chmodSync(STATE_FILE, 0o600); } catch {}
}

function loadProviders() {
  const raw = fs.readFileSync(PROVIDERS_FILE, 'utf8');
  return JSON.parse(raw);
}

let providerCache = { mtime: 0, list: null };
function providersLive() {
  try {
    const st = fs.statSync(PROVIDERS_FILE);
    if (!providerCache.list || st.mtimeMs !== providerCache.mtime) {
      providerCache = { mtime: st.mtimeMs, list: loadProviders() };
      PROVIDER_MAP.clear();
      for (const p of providerCache.list) PROVIDER_MAP.set(p.id, p);
    }
  } catch { /* 读失败就沿用旧缓存 */ }
  return providerCache.list || [];
}

const PROVIDERS = providersLive();
const PROVIDER_MAP = new Map(PROVIDERS.map((p) => [p.id, p]));

// ---------- 小工具 ----------
function localDate(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function shiftDate(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return localDate(dt);
}

function checkinStreak(dates, today = localDate()) {
  const set = new Set(dates || []);
  let cursor = today;
  if (!set.has(cursor)) {
    cursor = shiftDate(today, -1);
    if (!set.has(cursor)) return 0;
  }
  let n = 0;
  while (set.has(cursor)) {
    n += 1;
    cursor = shiftDate(cursor, -1);
  }
  return n;
}

function maskKey(k) {
  if (!k) return '(无需密钥)';
  if (k.length <= 8) return '••••••';
  return `${k.slice(0, 3)}••••${k.slice(-4)}`;
}

function publicKey(k) {
  return {
    id: k.id,
    providerId: k.providerId,
    label: k.label || '',
    baseUrl: k.baseUrl || '',
    model: k.model || '',
    keyMask: maskKey(k.key),
    hasKey: Boolean(k.key),
    expiresAt: k.expiresAt || '',
    note: k.note || '',
    createdAt: k.createdAt || '',
    lastTest: k.lastTest || null,
  };
}

function providerLabel(id) {
  if (id === 'custom') return '自定义';
  return PROVIDER_MAP.get(id)?.name || id;
}

function publicTask(t) {
  return {
    id: t.id,
    providerId: t.providerId || 'custom',
    name: t.name || '',
    url: t.url || '',
    method: t.method || 'GET',
    headers: t.headers || '',
    body: t.body || '',
    successKeywords: t.successKeywords || '',
    failKeywords: t.failKeywords || '',
    schedule: t.schedule || '08:00',
    enabled: Boolean(t.enabled),
    cookieMask: t.cookie ? `CK 已保存（${t.cookie.length} 字符）` : '未设置 CK',
    hasCookie: Boolean(t.cookie),
    createdAt: t.createdAt || '',
    lastRun: t.lastRun || null,
  };
}

function publicState() {
  const state = loadState();
  const today = localDate();
  const keys = state.keys.map(publicKey);
  const tasks = state.tasks.map(publicTask);
  const checkins = {};
  for (const p of providersLive()) {
    const dates = (state.checkins[p.id]?.dates) || [];
    checkins[p.id] = {
      dates,
      today: dates.includes(today),
      streak: checkinStreak(dates, today),
    };
  }
  const healthy = keys.filter((k) => k.lastTest?.ok).length;
  const failing = keys.filter((k) => k.lastTest && !k.lastTest.ok).length;
  const untested = keys.filter((k) => !k.lastTest).length;

  // 按币种/单位汇总各平台余额
  const balances = state.balances || {};
  const totals = {};
  let balanceKnown = 0;
  let balanceFailed = 0;
  for (const b of Object.values(balances)) {
    if (!b) continue;
    if (!b.ok) { balanceFailed += 1; continue; }
    balanceKnown += 1;
    const avail = b.available;
    if (typeof avail !== 'number') continue;
    const unit = b.unit || (b.currency === 'CNY' ? '¥' : b.currency === 'USD' ? '$' : b.currency || '');
    if (!unit) continue;
    totals[unit] = (totals[unit] || 0) + avail;
  }

  // 提醒
  const alerts = [];
  const now = Date.now();
  for (const k of keys) {
    const p = PROVIDER_MAP.get(k.providerId);
    const name = `${p?.name || k.providerId}${k.label ? ' · ' + k.label : ''}`;
    if (!k.lastTest) {
      alerts.push({ level: 'info', text: `「${name}」还没有测试过`, keyId: k.id });
    } else if (!k.lastTest.ok) {
      alerts.push({ level: 'bad', text: `「${name}」测试失败：${k.lastTest.message || '未知错误'}`, keyId: k.id });
    } else {
      const ageDays = (now - new Date(k.lastTest.at).getTime()) / 86400000;
      if (ageDays > 7) {
        alerts.push({ level: 'warn', text: `「${name}」已 ${Math.floor(ageDays)} 天未复测`, keyId: k.id });
      }
    }
    if (k.expiresAt) {
      const left = Math.ceil((new Date(k.expiresAt + 'T23:59:59').getTime() - now) / 86400000);
      if (left < 0) {
        alerts.push({ level: 'bad', text: `「${name}」额度/凭证已过期 ${-left} 天`, keyId: k.id });
      } else if (left <= 7) {
        alerts.push({ level: 'warn', text: `「${name}」还有 ${left} 天到期`, keyId: k.id });
      }
    }
  }
  for (const [pid, b] of Object.entries(balances)) {
    if (!b) continue;
    const name = providerLabel(pid);
    if (!b.ok) {
      alerts.push({ level: 'info', text: `「${name}」余额查询失败：${b.message || '未知原因'}`, providerId: pid, action: 'balance' });
    } else if (typeof b.available === 'number' && b.available <= 0) {
      alerts.push({ level: 'warn', text: `「${name}」余额已用尽`, providerId: pid, action: 'balance' });
    }
  }

  for (const t of tasks) {
    if (!t.enabled) continue;
    const label = `${providerLabel(t.providerId)}${t.name ? ' · ' + t.name : ''}`;
    if (!t.lastRun) {
      alerts.push({ level: 'info', text: `自动签到「${label}」还没有执行过`, taskId: t.id });
    } else if (!t.lastRun.ok) {
      alerts.push({
        level: 'bad',
        text: `自动签到「${label}」失败：${t.lastRun.message || '未知错误'}`,
        taskId: t.id,
      });
    }
  }
  for (const p of providersLive()) {
    if (!p.checkin) continue;
    const hasKey = keys.some((k) => k.providerId === p.id);
    if (hasKey && !checkins[p.id].today) {
      alerts.push({ level: 'info', text: `「${p.name}」今日还未打卡`, providerId: p.id });
    }
  }

  return {
    today,
    providers: providersLive(),
    keys,
    tasks,
    balances,
    checkins,
    alerts,
    stats: {
      keys: keys.length,
      healthy,
      failing,
      untested,
      providers: providersLive().length,
      checkinEnabled: providersLive().filter((p) => p.checkin).length,
      checkinDoneToday: providersLive().filter((p) => p.checkin && checkins[p.id]?.today).length,
      tasks: tasks.length,
      tasksEnabled: tasks.filter((t) => t.enabled).length,
      tasksFailed: tasks.filter((t) => t.enabled && t.lastRun && !t.lastRun.ok).length,
      balances: Object.entries(totals).map(([unit, amount]) => ({ unit, amount })),
      balanceKnown,
      balanceFailed,
    },
  };
}

// ---------- 余额 / 积分解析 ----------
function toNum(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function pickNum(obj, keys) {
  for (const k of keys) {
    if (obj && obj[k] !== undefined) {
      const n = toNum(obj[k]);
      if (n !== null) return n;
    }
  }
  return null;
}

function unwrap(json) {
  if (!json || typeof json !== 'object') return {};
  const d = json.data ?? json.Data ?? json.result;
  if (d && typeof d === 'object') return d;
  return json;
}

// 各平台余额解析器：返回统一的 { ok, available, total, used, granted, frozen, unit, currency }
const BALANCE_PARSERS = {
  modelscope(json) {
    const d = unwrap(json);
    const available = pickNum(d, ['available_balance', 'availableBalance', 'magicube_balance']);
    const total = pickNum(d, ['total_balance', 'totalBalance']);
    const frozen = pickNum(d, ['frozen_amount', 'frozenAmount']);
    return {
      available, total, frozen,
      unit: '魔粒', currency: '魔粒', kind: 'credits',
      ok: available !== null || total !== null,
    };
  },

  siliconflow(json) {
    const d = unwrap(json);
    const total = pickNum(d, ['totalBalance', 'balance', 'chargeBalance']);
    const used = pickNum(d, ['totalUsage']);
    return {
      available: total, total, used,
      unit: '¥', currency: 'CNY', kind: 'money',
      ok: total !== null,
    };
  },

  openrouter(json) {
    const d = unwrap(json);
    const granted = pickNum(d, ['total_credits', 'totalCredits']);
    const used = pickNum(d, ['total_usage', 'totalUsage']);
    const available = granted !== null && used !== null ? granted - used : granted;
    return {
      available, total: granted, used, granted,
      unit: '$', currency: 'USD', kind: 'money',
      ok: available !== null,
    };
  },

  zhipu(json) {
    const d = unwrap(json);
    const available = pickNum(d, ['availableBalance', 'balance']);
    const used = pickNum(d, ['totalSpendAmount']);
    const recharge = pickNum(d, ['rechargeAmount']);
    const give = pickNum(d, ['giveAmount']);
    const granted = (recharge ?? 0) + (give ?? 0) || null;
    return {
      available, used, granted,
      total: available,
      unit: '¥', currency: 'CNY', kind: 'money',
      ok: available !== null,
    };
  },

  // Numes 管理密钥：GET /api/v1/credits?currency=USD 返回 total_credits / total_usage
  numesCredits(json) {
    const d = unwrap(json);
    const credits = pickNum(d, ['total_credits']);
    const usage = pickNum(d, ['total_usage']);
    const currency = d.currency || 'USD';
    return {
      available: credits !== null && usage !== null ? credits - usage : null,
      total: credits, used: usage,
      unit: currency === 'BTC' ? '₿' : '$', currency, kind: 'money',
      ok: credits !== null && usage !== null,
    };
  },

  // Numes 推理密钥：GET /api/v1/key 返回 key 自身的额度与用量
  numesKey(json) {
    const d = unwrap(json);
    const limit = pickNum(d, ['limit']);
    const remaining = pickNum(d, ['limit_remaining']);
    const usage = pickNum(d, ['usage']);
    const currency = d.billing_currency || 'USD';
    return {
      available: remaining, total: limit, used: usage,
      unit: currency === 'BTC' ? '₿' : '$', currency, kind: 'money',
      ok: remaining !== null,
    };
  },

  // AMD Radeon Cloud：每日额度（美元）
  amd(json) {
    const d = unwrap(json);
    const available = pickNum(d, ['daily_cost_remaining_usd', 'dailyCostRemainingUsd']);
    const total = pickNum(d, ['daily_cost_limit_usd', 'dailyCostLimitUsd']);
    const used = pickNum(d, ['daily_cost_used_usd', 'dailyCostUsedUsd']);
    return {
      available, total, used,
      unit: '$', currency: 'USD', kind: 'money',
      ok: available !== null,
    };
  },

  // New-API / One-API 系：先试账号接口，再回退到令牌接口
  async newapi(base, cred = {}) {
    const root = base.replace(/\/+$/, '').replace(/\/v1$/, '');
    const auth = { accept: 'application/json' };
    if (cred.key) auth.authorization = `Bearer ${cred.key}`;
    if (cred.cookie) {
      auth.cookie = cred.cookie;
      for (const [k, v] of Object.entries(parseHeadersSafe(cred.headers))) {
        if (/^new-api-user$/i.test(k)) auth['new-api-user'] = String(v);
      }
    }
    let body = null;
    let status = 0;

    const self = await upstream(`${root}/api/user/self`, { headers: auth }, 12000).catch(() => null);
    if (self && self.ok) {
      const d = unwrap(self.json);
      const quota = pickNum(d, ['quota']);
      const usedQuota = pickNum(d, ['used_quota', 'usedQuota']);
      if (quota !== null) {
        const perUnit = await newApiPerUnit(root).catch(() => 500000);
        const unlimited = quota === -1 || d.unlimited_quota === true;
        const cur = await newApiCurrency(root).catch(() => 'USD');
        return {
          available: unlimited ? null : quota / perUnit,
          used: usedQuota !== null ? usedQuota / perUnit : null,
          unlimited,
          unit: cur === 'CNY' ? '¥' : '$',
          currency: cur,
          kind: 'money',
          ok: true,
        };
      }
      body = self.json; status = self.status;
    } else if (self) {
      body = self.json; status = self.status;
    }

    const tok = await upstream(`${root}/api/usage/token/`, { headers: auth }, 12000).catch(() => null);
    if (tok && tok.ok) {
      const d = unwrap(tok.json);
      const avail = pickNum(d, ['total_available']);
      const granted = pickNum(d, ['total_granted']);
      const used = pickNum(d, ['total_used']);
      if (avail !== null || granted !== null) {
        const perUnit = await newApiPerUnit(root).catch(() => 500000);
        const cur = await newApiCurrency(root).catch(() => 'USD');
        const unlimited = d.unlimited_quota === true;
        return {
          available: unlimited ? null : (avail !== null ? avail / perUnit : null),
          used: used !== null ? used / perUnit : null,
          granted: granted !== null ? granted / perUnit : null,
          unlimited,
          unit: cur === 'CNY' ? '¥' : '$',
          currency: cur,
          kind: 'money',
          ok: true,
        };
      }
      body = tok.json; status = tok.status;
    } else if (tok) {
      body = tok.json; status = tok.status;
    }

    return {
      ok: false,
      message: status ? `HTTP ${status}` : '无法读取余额（需要账号访问令牌，sk- 密钥通常只能读令牌额度）',
    };
  },

  generic(json) {
    const d = unwrap(json);
    const available = pickNum(d, [
      'available', 'available_balance', 'availableBalance', 'balance',
      'credits', 'credit', 'quota', 'remain', 'remain_quota', 'total_balance', 'totalBalance',
    ]);
    const used = pickNum(d, ['used', 'used_quota', 'total_usage', 'totalUsage']);
    return {
      available, used,
      unit: '', currency: '', kind: 'unknown',
      ok: available !== null,
    };
  },
};

async function newApiPerUnit(root) {
  const r = await upstream(`${root}/api/status`, { headers: { accept: 'application/json' } }, 8000);
  if (!r.ok) return 500000;
  const d = unwrap(r.json);
  const v = pickNum(d, ['quota_per_unit', 'quotaPerUnit']);
  return v && v > 0 ? v : 500000;
}

async function newApiCurrency(root) {
  const r = await upstream(`${root}/api/status`, { headers: { accept: 'application/json' } }, 8000);
  if (!r.ok) return 'USD';
  const d = unwrap(r.json);
  const t = d.quota_display_type || d.quotaDisplayType || d.currency;
  if (typeof t === 'string' && /cny|rmb|人民币/i.test(t)) return 'CNY';
  return 'USD';
}

function parseHeadersSafe(raw) {
  try {
    const o = JSON.parse(String(raw || '{}'));
    return o && typeof o === 'object' && !Array.isArray(o) ? o : {};
  } catch { return {}; }
}

// 凭据：优先 API 密钥，其次签到任务的 Cookie
function credentialFor(state, providerId) {
  const key = state.keys.find((k) => k.providerId === providerId);
  const task = state.tasks.find((t) => t.providerId === providerId && t.cookie);
  return {
    key: key?.key || '',
    cookie: task?.cookie || '',
    headers: task?.headers || '',
    baseUrl: key?.baseUrl || '',
  };
}

// 把 Cookie 串按平台要求整理（魔搭只要 m_session_id 或裸 token）
function cookieForProvider(providerId, raw) {
  const value = String(raw || '').trim().replace(/^cookie\s*:\s*/i, '');
  if (providerId !== 'modelscope') return value;
  if (value.includes('=')) {
    const sid = cookieValue(value, 'm_session_id');
    if (sid) return `m_session_id=${sid}`;
    return value;
  }
  return `m_session_id=${value}`;
}

async function runBalance(provider, cred) {
  const kind = provider.balanceKind || '';
  const at = new Date().toISOString();
  const base = normBase(cred.baseUrl || provider.baseUrl || '');
  const url = normBase(provider.balanceUrl || '');

  if (!kind) {
    return { at, ok: false, message: '该平台暂不支持余额查询' };
  }
  if (!cred.key && !cred.cookie && kind !== 'newapi') {
    return { at, ok: false, message: '需要先添加密钥或签到任务来提供凭据' };
  }

  try {
    if (kind === 'numes') {
      const api = 'https://api.numes.ai/api/v1';
      const key = String(cred.key || '').trim();
      if (!key) return { at, ok: false, message: '需要 Numes 密钥（sk- 推理密钥或 mk- 管理密钥）' };
      const headers = { accept: 'application/json', 'user-agent': DEFAULT_UA, authorization: `Bearer ${key}` };
      if (key.startsWith('mk-')) {
        // 管理密钥可读账户余额，USD / BTC 分开记账
        let usd = null;
        for (const cur of ['USD', 'BTC']) {
          const r = await upstream(`${api}/credits?currency=${cur}`, { headers }, 12000);
          if (!r.ok) {
            if (cur === 'USD') {
              const msg = r.json?.error?.message || r.json?.message || '';
              return { at, ok: false, status: r.status, message: `HTTP ${r.status}${msg ? ' · ' + String(msg).slice(0, 100) : ''}` };
            }
            continue;
          }
          const parsed = BALANCE_PARSERS.numesCredits(r.json);
          if (!parsed.ok) continue;
          if (!usd || (parsed.total || 0) > (usd.total || 0)) usd = parsed;
          if (cur === 'USD' && (parsed.total || 0) > 0) break;
        }
        if (!usd) return { at, ok: false, message: '响应里没有找到余额字段' };
        return { at, ...usd };
      }
      // 推理密钥：读自身额度与用量
      const r = await upstream(`${api}/key`, { headers }, 12000);
      if (!r.ok) {
        const msg = r.json?.error?.message || r.json?.message || '';
        return { at, ok: false, status: r.status, message: `HTTP ${r.status}${msg ? ' · ' + String(msg).slice(0, 100) : ''}` };
      }
      const parsed = BALANCE_PARSERS.numesKey(r.json);
      if (!parsed.ok) {
        return {
          at, ok: false,
          message: '该推理密钥未设额度上限，账户余额需用 Numes 管理密钥（mk-）查询',
        };
      }
      return { at, ...parsed };
    }

    if (kind === 'newapi') {
      if (!base && !cred.key && !cred.cookie) {
        return { at, ok: false, message: '需要先添加密钥或签到任务来提供凭据' };
      }
      const r = await BALANCE_PARSERS.newapi(base, cred);
      return { at, ...r };
    }

    const target = url || base;
    if (!target) return { at, ok: false, message: '缺少余额查询地址' };
    const headers = { accept: 'application/json', 'user-agent': DEFAULT_UA };
    if (cred.key) headers.authorization = `Bearer ${cred.key}`;
    else if (cred.cookie) headers.cookie = cookieForProvider(provider.id, cred.cookie);

    const r = await upstream(target, { headers }, 15000);
    if (!r.ok) {
      let msg = r.json?.message || r.json?.error?.message || r.json?.msg || '';
      if (/OperationNotAllowed/i.test(msg) || /Operation not allowed/i.test(msg)) {
        msg = '该令牌 scope 不含魔粒接口（需要网页登录态或更大权限的令牌）';
      }
      if (r.json?.code && !msg) msg = String(r.json.code);
      return { at, ok: false, status: r.status, message: `HTTP ${r.status}${msg ? ' · ' + String(msg).slice(0, 120) : ''}` };
    }
    const parsed = BALANCE_PARSERS[kind](r.json);
    if (!parsed.ok) {
      return { at, ok: false, status: r.status, message: '响应里没有找到余额字段' };
    }
    return { at, ...parsed };
  } catch (e) {
    return { at, ok: false, message: e?.name === 'TimeoutError' ? '请求超时' : (e?.message || String(e)) };
  }
}

// ---------- 上游调用 ----------
function normBase(url) {
  return String(url || '').trim().replace(/\/+$/, '');
}

async function upstream(url, options = {}, timeoutMs = 15000) {
  const res = await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* 非 JSON */ }
  return { status: res.status, ok: res.ok, text, json };
}

function extractModels(json) {
  if (!json) return [];
  const arr = Array.isArray(json.data) ? json.data : Array.isArray(json.models) ? json.models : [];
  return arr
    .map((m) => (typeof m === 'string' ? m : m?.id || m?.name || ''))
    .filter(Boolean)
    .map((s) => String(s).replace(/^models\//, ''));
}

function chooseModel(models, provider, exclude) {
  if (!models || !models.length) return '';
  const list = exclude ? models.filter((m) => m !== exclude) : models;
  if (provider.freeModelPattern) {
    try {
      const re = new RegExp(provider.freeModelPattern, 'i');
      const hit = list.find((m) => re.test(m));
      if (hit) return hit;
    } catch { /* 正则写错就退化为普通选择 */ }
  }
  const soft = list.find((m) => /free|flash-lite|flash|mini|small|instant|turbo/i.test(m));
  return soft || list[0] || '';
}

function authHeaders(key) {
  const headers = { 'content-type': 'application/json', accept: 'application/json' };
  if (key.key) headers.authorization = `Bearer ${key.key}`;
  return headers;
}

async function tryChat(base, headers, model) {
  const body = {
    model,
    messages: [{ role: 'user', content: 'ping' }],
    max_tokens: 8,
    temperature: 0,
  };
  try {
    let r = await upstream(`${base}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });
    if (r.status === 400 && /max_tokens/i.test(r.text)) {
      delete body.max_tokens;
      body.max_completion_tokens = 8;
      r = await upstream(`${base}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
    }
    return { ok: r.ok, status: r.status, text: r.text, json: r.json };
  } catch (e) {
    return { ok: false, status: 0, text: e?.name === 'TimeoutError' ? '请求超时' : (e?.message || String(e)), json: null };
  }
}

function pickErrorMessage(chat, modelsStatus, modelsErr) {
  const raw = String(chat?.text || '').trim();
  let detail = raw.slice(0, 240);
  try {
    const j = JSON.parse(raw);
    detail = j?.error?.message || j?.message || j?.detail || detail;
  } catch { /* 保持原文 */ }
  const parts = [];
  if (chat?.status) parts.push(`HTTP ${chat.status}`);
  if (detail) parts.push(detail);
  if (!parts.length && modelsErr) parts.push(modelsErr);
  if (!parts.length && modelsStatus) parts.push(`HTTP ${modelsStatus}`);
  return parts.join(' · ') || '无法连接';
}

async function runTest(key, provider) {
  const base = normBase(key.baseUrl || provider.baseUrl);
  const headers = authHeaders(key);
  const started = Date.now();

  let models = null;
  let modelsStatus = 0;
  let modelsErr = '';
  try {
    const r = await upstream(`${base}/models`, { headers });
    modelsStatus = r.status;
    if (r.ok) models = extractModels(r.json);
    else modelsErr = `模型列表 HTTP ${r.status}`;
  } catch (e) {
    modelsErr = e?.name === 'TimeoutError' ? '模型列表请求超时' : (e?.message || String(e));
  }

  let model = String(key.model || provider.defaultModel || '').trim() || chooseModel(models, provider);
  let chat = null;
  if (model) {
    chat = await tryChat(base, headers, model);
    if (!chat.ok && models?.length) {
      const alt = chooseModel(models, provider, model);
      if (alt && alt !== model) {
        const second = await tryChat(base, headers, alt);
        if (second.ok) {
          chat = second;
          model = alt;
        }
      }
    }
  }

  const ok = chat ? chat.ok : Boolean(models && models.length);
  let message;
  if (ok) {
    message = chat ? '对话测试成功' : '模型列表可读（未发起对话）';
  } else {
    message = pickErrorMessage(chat, modelsStatus, modelsErr);
  }

  return {
    at: new Date().toISOString(),
    ok,
    latencyMs: Date.now() - started,
    model,
    modelsCount: Array.isArray(models) ? models.length : null,
    status: chat?.status || modelsStatus || 0,
    message,
  };
}

// ---------- CK 自动签到引擎 ----------
const runningTasks = new Set();
const DEFAULT_UA = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';
const LOGIN_BAD_RE = /未登录|请先?登录|登录(已)?(失效|过期)|not\s*logged\s*in|unauthorized|invalid\s*(token|session)|session\s*expired|token\s*expired/i;

function splitKeywords(s) {
  return String(s || '').split(/[,，\n]/).map((x) => x.trim()).filter(Boolean);
}

function parseHeaders(raw) {
  const s = String(raw || '').trim();
  if (!s) return {};
  const obj = JSON.parse(s);
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    throw new Error('请求头需为 JSON 对象');
  }
  return obj;
}

function cookieValue(cookieStr, name) {
  const parts = String(cookieStr || '').split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim().toLowerCase() === name.toLowerCase()) {
      let v = part.slice(idx + 1).trim();
      if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
      return v;
    }
  }
  return '';
}

function safeDecode(v) {
  try { return decodeURIComponent(v); } catch { return v; }
}

async function executeTask(task) {
  const started = Date.now();
  const method = String(task.method || 'GET').toUpperCase();

  let customHeaders;
  try {
    customHeaders = parseHeaders(task.headers);
  } catch (e) {
    return {
      at: new Date().toISOString(),
      ok: false,
      status: 0,
      latencyMs: 0,
      message: '请求头 JSON 解析失败：' + e.message,
      snippet: '',
      cookieInvalid: false,
    };
  }

  const headers = { 'user-agent': DEFAULT_UA, accept: '*/*', ...customHeaders };
  if (task.cookie) {
    // 容错：允许用户粘贴成 "Cookie: xxx" 而不是纯值
    const raw = String(task.cookie).trim().replace(/^cookie\s*:\s*/i, '');
    let ck = raw;
    if (task.providerId === 'modelscope') {
      // 魔搭只需要 m_session_id，并可选带 X-CSRF-TOKEN
      const sid = cookieValue(raw, 'm_session_id');
      if (sid) {
        ck = `m_session_id=${sid}`;
        const csrf = cookieValue(raw, 'csrf_token');
        if (csrf) headers['x-csrf-token'] = safeDecode(csrf);
      } else if (!raw.includes('=')) {
        ck = `m_session_id=${raw}`;
      }
    }
    headers.cookie = ck;
  }
  const hasContentType = Object.keys(headers).some((k) => k.toLowerCase() === 'content-type');
  const body = ['POST', 'PUT', 'PATCH'].includes(method) && task.body ? String(task.body) : undefined;
  if (body && !hasContentType) headers['content-type'] = 'application/json';

  let status = 0;
  let text = '';
  try {
    const res = await fetch(task.url, {
      method,
      headers,
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(25000),
    });
    status = res.status;
    text = (await res.text()).slice(0, 20000);
  } catch (e) {
    const msg = e?.name === 'TimeoutError' ? '请求超时' : (e?.cause?.code || e?.message || String(e));
    return {
      at: new Date().toISOString(),
      ok: false,
      status: 0,
      latencyMs: Date.now() - started,
      message: msg,
      snippet: '',
      cookieInvalid: false,
    };
  }

  const successK = splitKeywords(task.successKeywords);
  const failK = splitKeywords(task.failKeywords);
  const cookieInvalid = status === 401 || status === 403 || LOGIN_BAD_RE.test(text);

  let parsed = null;
  try { parsed = JSON.parse(text); } catch { /* 非 JSON */ }
  let serverFlag = null;
  if (parsed && typeof parsed === 'object') {
    if (typeof parsed.success === 'boolean') serverFlag = parsed.success;
    else if (typeof parsed.Success === 'boolean') serverFlag = parsed.Success;
    else if (typeof parsed.ok === 'boolean') serverFlag = parsed.ok;
    else {
      const rawCode = parsed.Code ?? parsed.code;
      if (rawCode !== undefined && rawCode !== null && rawCode !== '') {
        const n = Number(rawCode);
        if (Number.isFinite(n)) serverFlag = n === 200 || n === 0;
      }
    }
  }
  const serverMsg = parsed && typeof parsed === 'object'
    ? String(parsed.message || parsed.Message || parsed.msg || '')
    : '';

  let ok = status >= 200 && status < 300;
  let message = '';
  const hitFail = failK.find((k) => text.includes(k));

  if (cookieInvalid) {
    ok = false;
    message = task.providerId === 'modelscope'
      ? 'CK/令牌已失效：重新登录，或在魔搭控制台创建 ms- 访问令牌填进 CK'
      : 'CK 可能已失效（需要重新登录）';
  } else if (serverFlag === false) {
    if (/已经?签到|已领取|already/i.test(serverMsg)) {
      ok = true;
      message = '今日已签到';
    } else {
      ok = false;
      message = serverMsg ? `服务端返回失败：${serverMsg}` : '服务端返回 success=false';
    }
  } else if (ok && serverFlag !== true && hitFail) {
    ok = false;
    message = '命中失败关键字：' + hitFail;
  } else if (ok && serverFlag !== true && successK.length && !successK.some((k) => text.includes(k))) {
    ok = false;
    message = '未匹配到成功关键字';
  } else if (ok) {
    message = serverFlag === true && serverMsg ? serverMsg : '签到成功';
  } else if (!message) {
    if (serverMsg) message = serverMsg;
    else if (parsed?.error?.message) message = String(parsed.error.message);
    else if (parsed?.error) message = String(parsed.error);
    else if (status >= 300 && status < 400) message = `被重定向 HTTP ${status}（可能 CK 失效）`;
    else message = `HTTP ${status}`;
  }

  return {
    at: new Date().toISOString(),
    ok,
    status,
    latencyMs: Date.now() - started,
    message,
    snippet: text.slice(0, 500),
    cookieInvalid,
  };
}

async function runTaskById(id) {
  if (runningTasks.has(id)) {
    throw Object.assign(new Error('任务正在执行'), { status: 409 });
  }
  runningTasks.add(id);
  try {
    const state = loadState();
    const task = state.tasks.find((t) => t.id === id);
    if (!task) throw Object.assign(new Error('签到任务不存在'), { status: 404 });
    const result = await executeTask(task);
    // 重新读取，避免覆盖等待期间的其他修改
    const fresh = loadState();
    const target = fresh.tasks.find((t) => t.id === id);
    if (target) {
      target.lastRun = result;
      saveState(fresh);
    }
    return { task: target ? publicTask(target) : null, result };
  } finally {
    runningTasks.delete(id);
  }
}

function schedulerTick() {
  let state;
  try {
    state = loadState();
  } catch {
    return;
  }
  const now = new Date();
  const today = localDate(now);
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  for (const t of state.tasks) {
    if (!t.enabled || !t.schedule) continue;
    if (runningTasks.has(t.id)) continue;
    const lastDate = t.lastRun?.at ? localDate(new Date(t.lastRun.at)) : '';
    if (lastDate === today) continue;
    if (hhmm < t.schedule) continue;
    runTaskById(t.id).catch((e) => console.error(`[task] ${t.name || t.id} 执行失败: ${e.message}`));
  }
}

// ---------- HTTP 层 ----------
function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 1_000_000) {
        reject(new Error('请求体过大'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try { resolve(JSON.parse(data)); } catch { reject(new Error('JSON 格式错误')); }
    });
    req.on('error', reject);
  });
}

const STATIC = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/app.js': 'app.js',
  '/style.css': 'style.css',
};

function serveStatic(res, pathname) {
  const file = STATIC[pathname];
  if (!file) return sendJson(res, 404, { error: 'not found' });
  const full = path.join(PUBLIC_DIR, file);
  let content;
  try { content = fs.readFileSync(full, 'utf8'); } catch { return sendJson(res, 500, { error: '页面文件缺失' }); }
  if (file === 'index.html') {
    content = content.replace('__PANEL_TOKEN_VALUE__', PANEL_TOKEN);
  }
  const type = file.endsWith('.js') ? 'text/javascript; charset=utf-8'
    : file.endsWith('.css') ? 'text/css; charset=utf-8'
    : 'text/html; charset=utf-8';
  res.writeHead(200, {
    'content-type': type,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(content);
}

function findKey(state, id) {
  return state.keys.find((k) => k.id === id);
}

function validateProvider(providerId) {
  const p = PROVIDER_MAP.get(providerId);
  if (!p) throw Object.assign(new Error('未知渠道'), { status: 400 });
  return p;
}

function validateTaskFields(body, existing = {}) {
  const url = String(body.url ?? existing.url ?? '').trim();
  if (!/^https?:\/\//i.test(url)) {
    throw Object.assign(new Error('签到 URL 需以 http(s):// 开头'), { status: 400 });
  }
  const method = String(body.method ?? existing.method ?? 'GET').toUpperCase();
  if (!['GET', 'POST', 'PUT', 'PATCH'].includes(method)) {
    throw Object.assign(new Error('不支持的请求方法'), { status: 400 });
  }
  const headers = String(body.headers ?? existing.headers ?? '').trim();
  if (headers) {
    try { parseHeaders(headers); } catch (e) {
      throw Object.assign(new Error(e.message), { status: 400 });
    }
  }
  const schedule = String(body.schedule ?? existing.schedule ?? '08:00').trim();
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(schedule)) {
    throw Object.assign(new Error('执行时间格式应为 HH:MM'), { status: 400 });
  }
  const providerId = String(body.providerId ?? existing.providerId ?? 'custom');
  if (providerId !== 'custom' && !PROVIDER_MAP.has(providerId)) {
    throw Object.assign(new Error('未知渠道'), { status: 400 });
  }
  return {
    providerId,
    name: String(body.name ?? existing.name ?? '').trim().slice(0, 80) || '未命名任务',
    url,
    method,
    headers,
    body: String(body.body ?? existing.body ?? '').slice(0, 20000),
    cookie: body.cookie !== undefined ? String(body.cookie).trim().slice(0, 20000) : String(existing.cookie || ''),
    successKeywords: String(body.successKeywords ?? existing.successKeywords ?? '').trim().slice(0, 500),
    failKeywords: String(body.failKeywords ?? existing.failKeywords ?? '').trim().slice(0, 500),
    schedule,
    enabled: body.enabled !== undefined ? Boolean(body.enabled) : Boolean(existing.enabled ?? true),
  };
}

async function handleApi(req, res, url) {
  // 会话令牌校验
  if (req.headers['x-panel-token'] !== PANEL_TOKEN) {
    return sendJson(res, 403, { error: '会话令牌无效，请刷新页面' });
  }

  const method = req.method || 'GET';
  const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
  const [, resource, id, action] = parts;

  if (method === 'GET' && resource === 'state') {
    return sendJson(res, 200, publicState());
  }

  if (method === 'POST' && resource === 'keys' && !id) {
    const body = await readBody(req);
    const provider = validateProvider(body.providerId);
    const key = String(body.key || '').trim();
    if (!provider.keyless && !key) {
      return sendJson(res, 400, { error: '请填写 API Key' });
    }
    const state = loadState();
    const record = {
      id: crypto.randomUUID(),
      providerId: provider.id,
      label: String(body.label || '').trim().slice(0, 80),
      key,
      baseUrl: normBase(body.baseUrl || provider.baseUrl),
      model: String(body.model || provider.defaultModel || '').trim(),
      expiresAt: String(body.expiresAt || '').trim(),
      note: String(body.note || '').trim().slice(0, 500),
      createdAt: new Date().toISOString(),
      lastTest: null,
    };
    state.keys.push(record);
    saveState(state);
    return sendJson(res, 201, { key: publicKey(record) });
  }

  if (method === 'PATCH' && resource === 'keys' && id) {
    const body = await readBody(req);
    const state = loadState();
    const record = findKey(state, id);
    if (!record) return sendJson(res, 404, { error: '密钥不存在' });
    const provider = validateProvider(record.providerId);
    if (body.label !== undefined) record.label = String(body.label).trim().slice(0, 80);
    if (body.baseUrl !== undefined) record.baseUrl = normBase(body.baseUrl);
    if (body.model !== undefined) record.model = String(body.model).trim();
    if (body.expiresAt !== undefined) record.expiresAt = String(body.expiresAt).trim();
    if (body.note !== undefined) record.note = String(body.note).trim().slice(0, 500);
    if (body.key !== undefined) {
      const key = String(body.key).trim();
      if (!key && !provider.keyless) return sendJson(res, 400, { error: 'API Key 不能为空' });
      record.key = key;
      record.lastTest = null;
    }
    if (body.baseUrl !== undefined || body.model !== undefined) record.lastTest = null;
    saveState(state);
    return sendJson(res, 200, { key: publicKey(record) });
  }

  if (method === 'DELETE' && resource === 'keys' && id) {
    const state = loadState();
    const record = findKey(state, id);
    if (!record) return sendJson(res, 404, { error: '密钥不存在' });
    state.keys = state.keys.filter((k) => k.id !== id);
    saveState(state);
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'POST' && resource === 'keys' && id && action === 'test') {
    const state = loadState();
    const record = findKey(state, id);
    if (!record) return sendJson(res, 404, { error: '密钥不存在' });
    const provider = PROVIDER_MAP.get(record.providerId) || { name: record.providerId, baseUrl: record.baseUrl };
    const result = await runTest(record, provider);
    record.lastTest = result;
    saveState(state);
    return sendJson(res, 200, { key: publicKey(record), result });
  }

  if (method === 'POST' && resource === 'keys' && id && action === 'reveal') {
    const state = loadState();
    const record = findKey(state, id);
    if (!record) return sendJson(res, 404, { error: '密钥不存在' });
    return sendJson(res, 200, { key: record.key || '' });
  }

  if (method === 'POST' && resource === 'keys' && id && action === 'models') {
    const state = loadState();
    const record = findKey(state, id);
    if (!record) return sendJson(res, 404, { error: '密钥不存在' });
    const provider = PROVIDER_MAP.get(record.providerId);
    const base = normBase(record.baseUrl || provider?.baseUrl || '');
    if (!base) return sendJson(res, 400, { error: '缺少 Base URL' });
    try {
      const r = await upstream(`${base}/models`, { headers: authHeaders(record) });
      if (!r.ok) return sendJson(res, 502, { error: `上游返回 HTTP ${r.status}`, detail: r.text.slice(0, 300) });
      const models = extractModels(r.json);
      return sendJson(res, 200, { models: models.slice(0, 500), count: models.length });
    } catch (e) {
      return sendJson(res, 502, { error: e?.name === 'TimeoutError' ? '请求超时' : (e?.message || String(e)) });
    }
  }

  if (method === 'POST' && resource === 'preview-models') {
    try {
      const body = await readBody(req);
      const provider = validateProvider(body.providerId);
      let key = String(body.key || '').trim();
      if (!key && body.id) {
        const saved = findKey(loadState(), String(body.id));
        if (saved) key = saved.key || '';
      }
      const base = normBase(body.baseUrl || provider.baseUrl);
      if (!base) return sendJson(res, 400, { error: '缺少 Base URL' });
      const headers = authHeaders({ key });
      const r = await upstream(`${base}/models`, { headers });
      if (!r.ok) return sendJson(res, 502, { error: `上游返回 HTTP ${r.status}`, detail: r.text.slice(0, 300) });
      const models = extractModels(r.json);
      return sendJson(res, 200, { models: models.slice(0, 500), count: models.length });
    } catch (e) {
      return sendJson(res, 502, { error: e?.name === 'TimeoutError' ? '请求超时' : (e?.message || String(e)) });
    }
  }

  if (method === 'POST' && resource === 'tasks' && !id) {
    const body = await readBody(req);
    const fields = validateTaskFields(body, {});
    const state = loadState();
    const task = {
      id: crypto.randomUUID(),
      ...fields,
      createdAt: new Date().toISOString(),
      lastRun: null,
    };
    state.tasks.push(task);
    saveState(state);
    return sendJson(res, 201, { task: publicTask(task) });
  }

  if (method === 'PATCH' && resource === 'tasks' && id && !action) {
    const body = await readBody(req);
    const state = loadState();
    const task = state.tasks.find((t) => t.id === id);
    if (!task) return sendJson(res, 404, { error: '签到任务不存在' });
    const fields = validateTaskFields(body, task);
    Object.assign(task, fields);
    // 改了请求本身，允许今天重新执行一次
    if (['cookie', 'url', 'method', 'headers', 'body'].some((k) => body[k] !== undefined)) {
      task.lastRun = null;
    }
    saveState(state);
    return sendJson(res, 200, { task: publicTask(task) });
  }

  if (method === 'DELETE' && resource === 'tasks' && id && !action) {
    const state = loadState();
    const task = state.tasks.find((t) => t.id === id);
    if (!task) return sendJson(res, 404, { error: '签到任务不存在' });
    state.tasks = state.tasks.filter((t) => t.id !== id);
    saveState(state);
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'POST' && resource === 'tasks' && id && action === 'run') {
    const { task, result } = await runTaskById(id);
    return sendJson(res, 200, { task, result });
  }

  if (method === 'POST' && resource === 'tasks' && id && action === 'reveal') {
    const state = loadState();
    const task = state.tasks.find((t) => t.id === id);
    if (!task) return sendJson(res, 404, { error: '签到任务不存在' });
    return sendJson(res, 200, { cookie: task.cookie || '' });
  }

  if (method === 'POST' && resource === 'providers' && id && action === 'balance') {
    const provider = providersLive().find((p) => p.id === id);
    if (!provider) return sendJson(res, 404, { error: '未知渠道' });
    const state = loadState();
    const cred = credentialFor(state, provider.id);
    const result = await runBalance(provider, cred);
    state.balances = state.balances || {};
    state.balances[provider.id] = result;
    saveState(state);
    return sendJson(res, 200, { providerId: provider.id, result });
  }

  if (method === 'POST' && resource === 'balances' && id === 'refresh') {
    const state = loadState();
    state.balances = state.balances || {};
    const results = [];
    for (const provider of providersLive()) {
      if (!provider.balanceKind) continue;
      const cred = credentialFor(state, provider.id);
      if (!cred.key && !cred.cookie) continue;
      const result = await runBalance(provider, cred);
      state.balances[provider.id] = result;
      results.push({ providerId: provider.id, ...result });
    }
    saveState(state);
    return sendJson(res, 200, { results });
  }

  if (method === 'POST' && resource === 'checkins' && id && action === 'toggle') {
    const provider = validateProvider(id);
    const state = loadState();
    const today = localDate();
    const dates = new Set(state.checkins[provider.id]?.dates || []);
    if (dates.has(today)) dates.delete(today);
    else dates.add(today);
    const kept = [...dates].sort().slice(-120);
    state.checkins[provider.id] = { dates: kept };
    saveState(state);
    return sendJson(res, 200, { providerId: provider.id, dates: kept, today: kept.includes(today), streak: checkinStreak(kept, today) });
  }

  if (method === 'POST' && resource === 'reveal-all') {
    // 永远不要提供批量导出：需要时逐条显示即可
    return sendJson(res, 403, { error: '不提供批量导出' });
  }

  return sendJson(res, 404, { error: '接口不存在' });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      serveStatic(res, url.pathname);
    } else {
      sendJson(res, 405, { error: 'method not allowed' });
    }
  } catch (e) {
    const status = e?.status || 400;
    if (!res.headersSent) sendJson(res, status, { error: e?.message || '请求失败' });
    else res.end();
  }
});

ensureData();
server.listen(PORT, HOST, () => {
  console.log(`\n  FreeAPI 控制台已启动`);
  console.log(`  打开地址：http://${HOST}:${PORT}`);
  console.log(`  数据文件：${STATE_FILE}（权限 600）`);
  console.log(`  仅监听本机，按 Ctrl+C 停止\n`);
});

// 每 30 秒检查一次是否有到点的签到任务
setInterval(schedulerTick, 30000);
schedulerTick();

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`端口 ${PORT} 已被占用。可用 PANEL_PORT=8788 npm start 换端口。`);
  } else {
    console.error(e);
  }
  process.exit(1);
});
