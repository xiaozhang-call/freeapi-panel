(function () {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const el = {
    tabs: $('tabs'),
    addBtn: $('addBtn'),
    alertDot: $('alertDot'),
    modal: $('modal'),
    modalTitle: $('modalTitle'),
    modalClose: $('modalClose'),
    form: $('keyForm'),
    fProvider: $('fProvider'),
    fLabel: $('fLabel'),
    fKey: $('fKey'),
    fBase: $('fBase'),
    fModel: $('fModel'),
    fExpires: $('fExpires'),
    fNote: $('fNote'),
    providerHint: $('providerHint'),
    keyHint: $('keyHint'),
    fetchModels: $('fetchModels'),
    modelList: $('modelList'),
    modelStatus: $('modelStatus'),
    cancelBtn: $('cancelBtn'),
    saveBtn: $('saveBtn'),
    toast: $('toast'),
    taskModal: $('taskModal'),
    taskModalTitle: $('taskModalTitle'),
    taskModalClose: $('taskModalClose'),
    taskForm: $('taskForm'),
    tProvider: $('tProvider'),
    tProviderHint: $('tProviderHint'),
    tName: $('tName'),
    tCookie: $('tCookie'),
    cookieHint: $('cookieHint'),
    tUrl: $('tUrl'),
    tMethod: $('tMethod'),
    tSchedule: $('tSchedule'),
    tHeaders: $('tHeaders'),
    tBody: $('tBody'),
    tSuccess: $('tSuccess'),
    tFail: $('tFail'),
    tEnabled: $('tEnabled'),
    taskCancelBtn: $('taskCancelBtn'),
    taskSaveBtn: $('taskSaveBtn'),
  };

  const TABS = ['overview', 'keys', 'providers', 'tasks', 'alerts'];
  let S = null;
  let currentTab = 'overview';
  let editingId = null;
  let editingTaskId = null;
  let providerFilter = '全部';
  const revealed = new Map();
  const revealedCookies = new Map();

  // ---------- 基础工具 ----------
  function esc(v) {
    return String(v ?? '').replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[c]));
  }

  async function api(path, opts = {}) {
    const headers = { 'x-panel-token': window.__PANEL_TOKEN__, ...(opts.headers || {}) };
    if (opts.body && !headers['content-type']) headers['content-type'] = 'application/json';
    const res = await fetch(path, { ...opts, headers });
    const text = await res.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = { error: text }; }
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    return data;
  }

  let toastTimer = null;
  function toast(msg, kind = '') {
    el.toast.textContent = msg;
    el.toast.className = 'toast' + (kind ? ' ' + kind : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.toast.className = 'toast hidden'; }, 3600);
  }

  function relTime(iso) {
    if (!iso) return '';
    const t = new Date(iso).getTime();
    if (!Number.isFinite(t)) return '';
    const diff = Date.now() - t;
    const min = Math.floor(diff / 60000);
    if (min < 1) return '刚刚';
    if (min < 60) return `${min} 分钟前`;
    const h = Math.floor(min / 60);
    if (h < 24) return `${h} 小时前`;
    const d = Math.floor(h / 24);
    if (d < 30) return `${d} 天前`;
    return new Date(iso).toLocaleDateString('zh-CN');
  }

  function daysLeft(dateStr) {
    if (!dateStr) return null;
    return Math.ceil((new Date(dateStr + 'T23:59:59').getTime() - Date.now()) / 86400000);
  }

  function formatNum(n) {
    if (typeof n !== 'number' || !Number.isFinite(n)) return '—';
    const abs = Math.abs(n);
    if (abs >= 1000) return n.toFixed(0);
    if (abs >= 10) return n.toFixed(2).replace(/\.00$/, '');
    return n.toFixed(4).replace(/0{1,2}$/, '').replace(/\.$/, '');
  }

  function riskInfo(risk) {
    if (risk === 'stable') return { label: '较稳定', cls: 'ok' };
    if (risk === 'limited') return { label: '可能变动', cls: 'warn' };
    return { label: '谨慎', cls: 'fail' };
  }

  function providerOf(id) {
    return S.providers.find((p) => p.id === id) || { id, name: id, baseUrl: '', freeForm: '', limits: '', notes: '' };
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        return ok;
      } catch {
        return false;
      }
    }
  }

  // ---------- 数据加载 ----------
  async function load() {
    try {
      S = await api('/api/state');
      render();
    } catch (e) {
      toast('加载失败：' + e.message, 'bad');
      if (!S) {
        $('tab-overview').innerHTML = `<div class="empty"><strong>无法连接本地服务</strong>${esc(e.message)}</div>`;
      }
    }
  }

  function render() {
    renderTabs();
    renderOverview();
    renderKeys();
    renderProviders();
    renderTasks();
    renderAlerts();
  }

  function renderTabs() {
    const pending = S.alerts.length;
    el.alertDot.classList.toggle('hidden', pending === 0);
    for (const btn of el.tabs.querySelectorAll('button')) {
      btn.classList.toggle('active', btn.dataset.tab === currentTab);
    }
    for (const section of document.querySelectorAll('.tab')) {
      section.classList.toggle('active', section.id === 'tab-' + currentTab);
    }
  }

  // ---------- 概览 ----------
  function renderOverview() {
    const st = S.stats;
    const html = [];
    html.push(`<div class="stats">
      <div class="stat"><div class="label">密钥总数</div><div class="value">${st.keys}</div></div>
      <div class="stat good"><div class="label">测试可用</div><div class="value">${st.healthy}</div></div>
      <div class="stat bad"><div class="label">测试失败</div><div class="value">${st.failing}</div></div>
      <div class="stat accent"><div class="label">额度打卡</div><div class="value">${st.checkinDoneToday}<span class="unit">/ ${st.checkinEnabled}</span></div></div>
      <div class="stat ${st.tasksFailed ? 'bad' : 'accent'}"><div class="label">自动签到</div><div class="value">${st.tasksEnabled}<span class="unit">/ ${st.tasks} 启用</span></div></div>
    </div>`);

    if (st.balanceKnown || st.balanceFailed) {
      const totals = (st.balances || []).map((b) => {
        const sym = b.unit.length > 1 ? '' : b.unit;
        const suffix = b.unit.length > 1 ? ' ' + b.unit : '';
        return `${sym}${formatNum(b.amount)}${suffix}`;
      });
      html.push(`<div class="section-title"><span>余额 / 积分</span><span>${st.balanceKnown} 个可用${st.balanceFailed ? ' · ' + st.balanceFailed + ' 个失败' : ''}</span></div>`);
      html.push(`<div class="balance-summary">
        ${totals.length ? totals.map((t) => `<div class="balance-total">${esc(t)}</div>`).join('') : '<div class="balance-total muted">暂无余额数据</div>'}
      </div>`);
    }

    html.push(`<div class="section-title"><span>待处理</span><span>${S.alerts.length} 项</span></div>`);
    if (!S.alerts.length) {
      html.push(`<div class="empty"><strong>一切正常</strong>没有需要处理的提醒。</div>`);
    } else {
      html.push('<div class="alert-list">');
      for (const a of S.alerts.slice(0, 6)) {
        html.push(`<div class="alert-item ${a.level}">
          <span class="mark"></span>
          <span class="grow">${esc(a.text)}</span>
          ${a.keyId ? `<button class="mini-btn" data-action="${a.action === 'balance' ? 'balance' : 'test'}" data-id="${esc(a.keyId)}">${a.action === 'balance' ? '查余额' : '测试'}</button>` : ''}
          ${a.providerId ? `<button class="mini-btn" data-action="checkin" data-pid="${esc(a.providerId)}">打卡</button>` : ''}
          ${a.taskId ? `<button class="mini-btn" data-action="run-task" data-tid="${esc(a.taskId)}">执行</button>` : ''}
        </div>`);
      }
      if (S.alerts.length > 6) {
        html.push(`<button class="btn ghost small" data-action="goto-alerts">查看全部 ${S.alerts.length} 项 →</button>`);
      }
      html.push('</div>');
    }

    const checkProviders = S.providers.filter((p) => p.checkin);
    html.push(`<div class="section-title"><span>每日额度打卡（手动）</span><span>${st.checkinDoneToday} / ${checkProviders.length}</span></div>`);
    html.push('<div class="checkin-grid">');
    for (const p of checkProviders) {
      const c = S.checkins[p.id] || { today: false, streak: 0 };
      html.push(`<div class="checkin">
        <div style="min-width:0">
          <div class="name">${esc(p.name)}</div>
          <div class="streak">连续 ${c.streak} 天</div>
        </div>
        <button class="${c.today ? 'done' : ''}" data-action="checkin" data-pid="${esc(p.id)}">${c.today ? '已打卡' : '打卡'}</button>
      </div>`);
    }
    html.push('</div>');

    html.push(`<div class="section-title"><span>说明</span></div>
      <div class="card" style="font-size:12.5px;color:var(--muted);line-height:1.65">
        上面的“今日打卡”只是本地记录，不会自动签到。要在每天固定时间自动执行，请到
        <strong style="color:var(--text)">“签到”</strong>页配置 CK 任务，只用于你自己的账号。<br>
        各平台额度、模型名单变动很快，测试按钮会真实调用一次（仅 8 token），请按需使用。
      </div>`);

    $('tab-overview').innerHTML = html.join('');
  }

  // ---------- 密钥 ----------
  function keyStatus(k) {
    if (!k.lastTest) return { label: '未测试', cls: 'idle' };
    if (k.lastTest.ok) return { label: '可用', cls: 'ok' };
    return { label: '失败', cls: 'fail' };
  }

  function renderKeys() {
    if (!S.keys.length) {
      $('tab-keys').innerHTML = `<div class="empty">
        <strong>还没有密钥</strong>
        点右上角“添加密钥”，把各平台的 Key 收进来统一管理。
      </div>`;
      return;
    }
    const html = ['<div class="key-list">'];
    // 按渠道分组展示顺序稳定：先按 provider 在目录中的顺序
    const order = new Map(S.providers.map((p, i) => [p.id, i]));
    const keys = [...S.keys].sort((a, b) => (order.get(a.providerId) ?? 99) - (order.get(b.providerId) ?? 99));
    for (const k of keys) {
      const p = providerOf(k.providerId);
      const status = keyStatus(k);
      const left = daysLeft(k.expiresAt);
      const revealedKey = revealed.get(k.id);
      const model = k.model || p.defaultModel || '';
      const htmlParts = [];
      htmlParts.push(`<div class="key-card">
        <div class="key-head">
          <div style="min-width:0">
            <div class="key-title">${esc(p.name)}${k.label ? ' · ' + esc(k.label) : ''}</div>
            <div class="key-sub">${esc(model || '未指定模型')}</div>
          </div>
          <span class="badge ${status.cls}">${status.label}</span>
        </div>`);
      htmlParts.push('<div class="key-meta">');
      htmlParts.push(`<span class="chip mono">${esc(k.keyMask)}</span>`);
      if (k.expiresAt) {
        const d = left !== null ? left : 0;
        const cls = d < 0 ? 'bad' : d <= 7 ? 'warn' : '';
        const text = d < 0 ? `已过期 ${-d} 天` : `剩 ${d} 天`;
        htmlParts.push(`<span class="chip ${cls}">到期 ${esc(k.expiresAt)} · ${text}</span>`);
      }
      if (k.baseUrl && k.baseUrl !== p.baseUrl) {
        htmlParts.push(`<span class="chip" title="${esc(k.baseUrl)}">自定义地址</span>`);
      }
      if (k.note) htmlParts.push(`<span class="chip" title="${esc(k.note)}">${esc(k.note)}</span>`);
      htmlParts.push('</div>');

      if (k.lastTest) {
        const t = k.lastTest;
        htmlParts.push(`<div class="test-note ${t.ok ? 'ok' : 'fail'}">
          ${esc(t.message || (t.ok ? '可用' : '失败'))}
          <br><span style="color:var(--muted)">${relTime(t.at)} · ${t.latencyMs} ms${t.model ? ' · ' + esc(t.model) : ''}${t.modelsCount != null ? ' · ' + t.modelsCount + ' 个模型' : ''}</span>
        </div>`);
      } else {
        htmlParts.push(`<div class="test-note">还没有测试过。点“测试”会向上游发一次最小请求。</div>`);
      }

      if (revealedKey) {
        htmlParts.push(`<div class="key-plain">${esc(revealedKey)}</div>`);
      }

      htmlParts.push(`<div class="key-actions">
        <button class="btn ghost small" data-action="${revealedKey ? 'hide' : 'reveal'}" data-id="${esc(k.id)}">${revealedKey ? '隐藏' : '显示'}</button>
        <button class="btn ghost small" data-action="copy" data-id="${esc(k.id)}">复制</button>
        <button class="btn small good" data-action="test" data-id="${esc(k.id)}">测试</button>
        <button class="btn ghost small" data-action="edit" data-id="${esc(k.id)}">编辑</button>
        <button class="btn danger small" data-action="del" data-id="${esc(k.id)}">删除</button>
      </div>`);
      htmlParts.push('</div>');
      html.push(htmlParts.join(''));
    }
    html.push('</div>');
    $('tab-keys').innerHTML = html.join('');
  }

  // ---------- 自动签到任务 ----------
  function taskStatus(t) {
    if (!t.enabled) return { label: '已停用', cls: 'idle' };
    if (!t.lastRun) return { label: '未执行', cls: 'idle' };
    if (t.lastRun.ok) return { label: '成功', cls: 'ok' };
    return { label: '失败', cls: 'fail' };
  }

  function taskProviderName(id) {
    if (id === 'custom') return '自定义';
    return providerOf(id).name;
  }

  function renderTasks() {
    const tasks = S.tasks || [];
    const html = [];
    const rewardProviders = S.providers.filter((p) => p.reward || p.balanceKind);
    const balMap = S.balances || {};
    const known = Object.values(balMap).filter((b) => b?.ok).length;
    const totals = (S.stats.balances || []).map((b) => {
      const sym = b.unit.length > 1 ? '' : b.unit;
      const suffix = b.unit.length > 1 ? ' ' + b.unit : '';
      return `${sym}${formatNum(b.amount)}${suffix}`;
    });
    html.push(`<div class="section-title"><span>签到领积分 / API 余额</span><span>${rewardProviders.length} 个平台 · ${known} 个有余额</span></div>`);
    if (totals.length) {
      html.push(`<div class="balance-summary">${totals.map((t) => `<div class="balance-total">${esc(t)}</div>`).join('')}<button class="btn small" data-action="balance-all">刷新全部余额</button></div>`);
    } else {
      html.push(`<div class="refresh-row"><button class="btn small" data-action="balance-all">刷新全部余额</button></div>`);
    }
    html.push('<div class="reward-list">');
    for (const p of rewardProviders) {
      const b = balMap[p.id];
      const hasCred = Boolean((S.keys || []).some((k) => k.providerId === p.id) || (S.tasks || []).some((t) => t.providerId === p.id && t.hasCookie));
      let balHtml = '';
      if (b?.ok) {
        const money = typeof b.available === 'number'
          ? `${b.unit && b.unit.length > 1 ? '' : b.unit}${formatNum(b.available)}${b.unit && b.unit.length > 1 ? ' ' + b.unit : ''}`
          : (b.unlimited ? '不限额度' : '未知');
        const low = typeof b.available === 'number' && b.available <= 0;
        balHtml = `<div class="balance-line ${low ? 'low' : ''}">
          <span class="balance-amount">${esc(money)}</span>
          <span class="balance-label">余额${b.used != null ? ' · 已用 ' + formatNum(b.used) : ''}</span>
          <span class="balance-time">${relTime(b.at)}</span>
        </div>`;
      } else if (b) {
        balHtml = `<div class="balance-line fail">
          <span class="balance-label">${esc(b.message || '查询失败')}</span>
          <span class="balance-time">${relTime(b.at)}</span>
        </div>`;
      }
      html.push(`<div class="reward-item">
        <div class="reward-main">
          <div class="reward-name">${esc(p.name)} <span class="reward-tag">${p.apiCompatible === false ? '产品内' : 'API 余额'}</span></div>
          <div class="reward-amount">${p.reward ? '🎁 ' + esc(p.reward) : esc(p.freeForm || '按量计费')}</div>
          ${balHtml}
        </div>
        <div class="reward-actions">
          <a href="${esc(p.checkinPage || p.consoleUrl)}" target="_blank" rel="noopener noreferrer">去签到 ↗</a>
          ${hasCred ? `<button data-action="balance" data-pid="${esc(p.id)}">${b?.ok ? '刷新' : '查余额'}</button>` : ''}
          <button data-action="add-task-provider" data-pid="${esc(p.id)}">+ 任务</button>
        </div>
      </div>`);
    }
    html.push('</div>');
    html.push(`<div class="section-title"><span>自动签到任务</span><span>${tasks.length} 个</span></div>`);
    html.push(`<div class="notice">
      仅用于<strong>你自己账号</strong>的 CK 签到。不会绕过验证码、不会自动注册；平台规则限制或封号风险由你自行承担。
      需保持本面板运行，到点才会执行。
    </div>`);
    html.push(`<div style="margin:10px 0"><button class="btn primary" data-action="add-task">＋ 添加 CK 签到任务</button></div>`);
    if (!tasks.length) {
      html.push(`<div class="empty"><strong>还没有签到任务</strong>
        点“添加 CK 签到任务”，填入签到 URL 和 Cookie，先点“立即签到”确认成功。</div>`);
    } else {
      html.push('<div class="key-list">');
      for (const t of tasks) {
        const st = taskStatus(t);
        const cookieRevealed = revealedCookies.get(t.id);
        html.push(`<div class="key-card task-card">
          <div class="key-head">
            <div style="min-width:0">
              <div class="key-title">${esc(taskProviderName(t.providerId))}${t.name ? ' · ' + esc(t.name) : ''}</div>
              <div class="key-sub">每天 ${esc(t.schedule)} · ${esc(t.method)}</div>
            </div>
            <span class="badge ${st.cls}">${st.label}</span>
          </div>
          <div class="key-meta">
            <span class="chip mono">${esc(t.cookieMask)}</span>
            ${t.successKeywords ? `<span class="chip">成功关键字：${esc(t.successKeywords)}</span>` : ''}
            ${t.enabled ? '<span class="chip good">已启用</span>' : '<span class="chip">已停用</span>'}
          </div>
          <div class="task-url">${esc(t.url)}</div>`);
        if (t.lastRun) {
          html.push(`<div class="test-note ${t.lastRun.ok ? 'ok' : 'fail'}">
            ${esc(t.lastRun.message || (t.lastRun.ok ? '签到成功' : '失败'))}
            <br><span style="color:var(--muted)">${relTime(t.lastRun.at)} · HTTP ${t.lastRun.status} · ${t.lastRun.latencyMs} ms</span>
          </div>`);
          if (t.lastRun.snippet) {
            html.push(`<details class="help-box" style="margin-top:8px"><summary>查看响应片段</summary><div style="margin-top:6px;word-break:break-all;white-space:pre-wrap">${esc(t.lastRun.snippet)}</div></details>`);
          }
        } else {
          html.push(`<div class="test-note">还没有执行过。建议先点“立即签到”验证 CK 是否有效。</div>`);
        }
        if (cookieRevealed) html.push(`<div class="key-plain">${esc(cookieRevealed)}</div>`);
        html.push(`<div class="task-actions">
          <button class="btn small good" data-action="run-task" data-tid="${esc(t.id)}">立即签到</button>
          <button class="btn ghost small" data-action="toggle-task" data-tid="${esc(t.id)}">${t.enabled ? '停用' : '启用'}</button>
          <button class="btn ghost small" data-action="edit-task" data-tid="${esc(t.id)}">编辑</button>
          <button class="btn ghost small" data-action="${cookieRevealed ? 'hide-task' : 'reveal-task'}" data-tid="${esc(t.id)}">${cookieRevealed ? '隐藏 CK' : '显示 CK'}</button>
          <button class="btn ghost small" data-action="copy-task-cookie" data-tid="${esc(t.id)}">复制 CK</button>
          <button class="btn danger small" data-action="del-task" data-tid="${esc(t.id)}">删除</button>
        </div>`);
        html.push('</div>');
      }
      html.push('</div>');
    }
    $('tab-tasks').innerHTML = html.join('');
  }

  function populateTaskProviderSelect() {
    const opt = (p) => `<option value="${esc(p.id)}">${esc(p.name)}${p.reward ? ' · ' + esc(p.reward) : ''}</option>`;
    const reward = S.providers.filter((p) => p.reward);
    const others = S.providers.filter((p) => !p.reward);
    el.tProvider.innerHTML =
      (reward.length ? `<optgroup label="签到领积分 / 余额">${reward.map(opt).join('')}</optgroup>` : '') +
      (others.length ? `<optgroup label="其他渠道">${others.map(opt).join('')}</optgroup>` : '') +
      '<option value="custom">自定义</option>';
  }

  function taskProviderHintText(p) {
    return [p.reward, p.checkinHint].filter(Boolean).join(' · ');
  }

  function applyTaskProviderPreset() {
    const p = providerOf(el.tProvider.value);
    el.tProviderHint.textContent = taskProviderHintText(p);
    if (editingTaskId) return;
    el.tUrl.value = p.checkinUrl || '';
    el.tMethod.value = p.checkinMethod || 'GET';
    el.tSuccess.value = p.checkinKeywords || '';
  }

  function openTaskAdd(providerId) {
    editingTaskId = null;
    el.taskModalTitle.textContent = '添加 CK 签到任务';
    el.taskSaveBtn.textContent = '保存任务';
    el.tProvider.disabled = false;
    const defaultProvider = S.providers.find((p) => p.reward)?.id || S.providers[0]?.id || 'custom';
    el.tProvider.value = providerId || defaultProvider;
    el.tName.value = '';
    el.tCookie.value = '';
    el.tCookie.placeholder = '从浏览器请求头里复制整段 Cookie';
    el.cookieHint.textContent = 'CK 等同于登录凭证，只保存在本机，请勿外传。';
    el.tUrl.value = '';
    el.tMethod.value = 'GET';
    el.tSchedule.value = '08:00';
    el.tHeaders.value = '';
    el.tBody.value = '';
    el.tSuccess.value = '';
    el.tFail.value = '';
    el.tEnabled.checked = true;
    applyTaskProviderPreset();
    el.taskModal.classList.remove('hidden');
    setTimeout(() => el.tUrl.focus(), 60);
  }

  function openTaskEdit(tid) {
    const t = S.tasks.find((x) => x.id === tid);
    if (!t) return;
    editingTaskId = tid;
    el.taskModalTitle.textContent = '编辑 CK 签到任务';
    el.taskSaveBtn.textContent = '保存修改';
    el.tProvider.disabled = false;
    el.tProvider.value = t.providerId || 'custom';
    el.tProviderHint.textContent = taskProviderHintText(providerOf(t.providerId));
    el.tName.value = t.name || '';
    el.tCookie.value = '';
    el.tCookie.placeholder = t.hasCookie ? '已保存 CK，留空表示不修改' : '此任务还没有 CK';
    el.cookieHint.textContent = t.hasCookie ? 'CK 已保存；留空保持不变。' : 'CK 等同于登录凭证，只保存在本机，请勿外传。';
    el.tUrl.value = t.url || '';
    el.tMethod.value = t.method || 'GET';
    el.tSchedule.value = t.schedule || '08:00';
    el.tHeaders.value = t.headers || '';
    el.tBody.value = t.body || '';
    el.tSuccess.value = t.successKeywords || '';
    el.tFail.value = t.failKeywords || '';
    el.tEnabled.checked = Boolean(t.enabled);
    el.taskModal.classList.remove('hidden');
    setTimeout(() => el.tName.focus(), 60);
  }

  function closeTaskModal() {
    el.taskModal.classList.add('hidden');
    editingTaskId = null;
  }

  async function saveTask(ev) {
    ev.preventDefault();
    const payload = {
      providerId: el.tProvider.value,
      name: el.tName.value.trim(),
      url: el.tUrl.value.trim(),
      method: el.tMethod.value,
      headers: el.tHeaders.value.trim(),
      body: el.tBody.value,
      successKeywords: el.tSuccess.value.trim(),
      failKeywords: el.tFail.value.trim(),
      schedule: el.tSchedule.value,
      enabled: el.tEnabled.checked,
    };
    const cookie = el.tCookie.value.trim();
    try {
      el.taskSaveBtn.disabled = true;
      el.taskSaveBtn.textContent = '保存中…';
      if (editingTaskId) {
        if (cookie) payload.cookie = cookie;
        await api('/api/tasks/' + encodeURIComponent(editingTaskId), {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        toast('任务已保存');
      } else {
        payload.cookie = cookie;
        await api('/api/tasks', { method: 'POST', body: JSON.stringify(payload) });
        toast('已添加签到任务，先点“立即签到”验证');
      }
      closeTaskModal();
      await load();
      switchTab('tasks');
    } catch (e) {
      toast(e.message, 'bad');
    } finally {
      el.taskSaveBtn.disabled = false;
      el.taskSaveBtn.textContent = editingTaskId ? '保存修改' : '保存任务';
    }
  }

  async function actionRunTask(tid, btn) {
    try {
      if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner"></span>执行中';
      }
      const data = await api('/api/tasks/' + encodeURIComponent(tid) + '/run', { method: 'POST', body: '{}' });
      await load();
      const r = data.result;
      toast(r.ok ? `签到成功 · HTTP ${r.status} · ${r.latencyMs} ms` : '签到失败：' + r.message, r.ok ? '' : 'bad');
    } catch (e) {
      toast('执行失败：' + e.message, 'bad');
      await load();
    }
  }

  async function actionRevealTask(tid) {
    try {
      const data = await api('/api/tasks/' + encodeURIComponent(tid) + '/reveal', { method: 'POST', body: '{}' });
      if (!data.cookie) return toast('该任务没有保存 CK', 'warn');
      revealedCookies.set(tid, data.cookie);
      renderTasks();
    } catch (e) {
      toast(e.message, 'bad');
    }
  }

  async function actionCopyTaskCookie(tid) {
    let ck = revealedCookies.get(tid);
    try {
      if (!ck) {
        const data = await api('/api/tasks/' + encodeURIComponent(tid) + '/reveal', { method: 'POST', body: '{}' });
        ck = data.cookie;
        if (ck) revealedCookies.set(tid, ck);
      }
      if (!ck) return toast('该任务没有保存 CK', 'warn');
      const ok = await copyText(ck);
      toast(ok ? '已复制 CK' : '复制失败', ok ? '' : 'warn');
    } catch (e) {
      toast(e.message, 'bad');
    }
  }

  async function actionToggleTask(tid) {
    const t = S.tasks.find((x) => x.id === tid);
    if (!t) return;
    try {
      await api('/api/tasks/' + encodeURIComponent(tid), {
        method: 'PATCH',
        body: JSON.stringify({ enabled: !t.enabled }),
      });
      await load();
      toast(!t.enabled ? '已启用' : '已停用');
    } catch (e) {
      toast(e.message, 'bad');
    }
  }

  async function actionDeleteTask(tid) {
    const t = S.tasks.find((x) => x.id === tid);
    const name = t ? `${taskProviderName(t.providerId)}${t.name ? ' · ' + t.name : ''}` : '该任务';
    if (!window.confirm(`确定删除签到任务「${name}」？此操作不可恢复。`)) return;
    try {
      await api('/api/tasks/' + encodeURIComponent(tid), { method: 'DELETE' });
      revealedCookies.delete(tid);
      toast('已删除');
      await load();
    } catch (e) {
      toast(e.message, 'bad');
    }
  }

  // ---------- 渠道 ----------
  function renderProviders() {
    const groups = ['全部', ...new Set(S.providers.map((p) => p.group))];
    const list = S.providers.filter((p) => providerFilter === '全部' || p.group === providerFilter);
    const html = [];
    html.push('<div class="section-title"><span>免费渠道</span><span>' + S.providers.length + ' 个 · 信息会变，以官网为准</span></div>');
    html.push('<div class="filter-row">');
    for (const g of groups) {
      html.push(`<button class="${g === providerFilter ? 'active' : ''}" data-action="filter" data-group="${esc(g)}">${esc(g)}</button>`);
    }
    html.push('</div>');

    if (!list.length) {
      html.push('<div class="empty" style="margin-top:10px">这个分组下暂时没有渠道。</div>');
    } else {
      html.push('<div class="provider-list" style="margin-top:10px">');
      for (const p of list) {
        const risk = riskInfo(p.risk);
        const c = S.checkins[p.id] || { today: false, streak: 0 };
        html.push(`<div class="provider-card">
          <div class="provider-head">
            <div style="min-width:0">
              <div class="provider-name">${esc(p.name)}</div>
              <div class="provider-group">${esc(p.group)}</div>
            </div>
            <span class="badge ${risk.cls}">${risk.label}</span>
          </div>
          <div class="freeform">${esc(p.freeForm)}</div>
          ${p.reward ? `<div class="reward-line">🎁 ${esc(p.reward)}${p.apiCompatible === false ? ' · 仅产品内使用' : ''}</div>` : ''}
          <div class="provider-limits">${esc(p.limits)}</div>
          ${p.notes ? `<div class="provider-notes">${esc(p.notes)}</div>` : ''}
          <div class="provider-links">
            <a class="accent" href="${esc(p.consoleUrl)}" target="_blank" rel="noopener noreferrer">注册 / 控制台 ↗</a>
            <a href="${esc(p.docsUrl)}" target="_blank" rel="noopener noreferrer">文档 ↗</a>
            ${p.reward && p.checkinPage ? `<a class="accent" href="${esc(p.checkinPage)}" target="_blank" rel="noopener noreferrer">去签到 ↗</a>` : ''}
            ${p.apiCompatible !== false && p.baseUrl ? `<button data-action="add-provider" data-pid="${esc(p.id)}">添加密钥</button>` : ''}
            ${p.baseUrl ? `<button data-action="copybase" data-pid="${esc(p.id)}">复制 Base URL</button>` : ''}
            ${p.checkin ? `<button data-action="checkin" data-pid="${esc(p.id)}">${c.today ? '今日已打卡 ✓' : '今日打卡'}</button>` : ''}
          </div>
          <div class="provider-foot">
            ${p.cardRequired ? '需绑定支付方式' : '无需绑卡'} · ${p.phoneRequired ? '需手机号验证' : '无需手机号'} · ${esc(p.region || '')} · 核对 ${esc(p.verifiedAt || '')}
          </div>
        </div>`);
      }
      html.push('</div>');
    }
    $('tab-providers').innerHTML = html.join('');
  }

  // ---------- 提醒 ----------
  function renderAlerts() {
    if (!S.alerts.length) {
      $('tab-alerts').innerHTML = `<div class="empty">
        <strong>没有提醒</strong>
        所有密钥都在正常状态，今日打卡也完成了。
      </div>`;
      return;
    }
    const html = ['<div class="section-title"><span>全部提醒</span><span>' + S.alerts.length + ' 项</span></div>', '<div class="alert-list">'];
    for (const a of S.alerts) {
      html.push(`<div class="alert-item ${a.level}">
        <span class="mark"></span>
        <span class="grow">${esc(a.text)}</span>
        ${a.keyId ? `<button class="mini-btn" data-action="test" data-id="${esc(a.keyId)}">测试</button>` : ''}
        ${a.providerId ? `<button class="mini-btn" data-action="checkin" data-pid="${esc(a.providerId)}">打卡</button>` : ''}
        ${a.taskId ? `<button class="mini-btn" data-action="run-task" data-tid="${esc(a.taskId)}">执行</button>` : ''}
      </div>`);
    }
    html.push('</div>');
    $('tab-alerts').innerHTML = html.join('');
  }

  // ---------- 弹窗 ----------
  function populateProviderSelect() {
    const groups = [...new Set(S.providers.map((p) => p.group))];
    el.fProvider.innerHTML = groups.map((g) =>
      `<optgroup label="${esc(g)}">` +
      S.providers.filter((p) => p.group === g)
        .map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`)
        .join('') +
      '</optgroup>'
    ).join('');
  }

  function updateProviderFields(scroll = false) {
    const p = providerOf(el.fProvider.value);
    el.providerHint.textContent = p.freeForm || '';
    el.keyHint.textContent = p.keyHint || (p.keyless ? '此渠道无需密钥' : '');
    el.fBase.placeholder = p.baseUrl || '';
    el.fModel.placeholder = p.defaultModel ? `默认：${p.defaultModel}` : '留空则自动挑选';
    el.fKey.placeholder = p.keyless ? '可留空（此渠道支持免 Key）' : '粘贴 API Key';
    if (!scroll && !editingId) {
      el.fBase.value = p.baseUrl || '';
      el.fModel.value = p.defaultModel || '';
    }
  }

  function openAdd(providerId) {
    editingId = null;
    el.modalTitle.textContent = '添加密钥';
    el.fProvider.disabled = false;
    el.fProvider.value = providerId || S.providers[0].id;
    el.fLabel.value = '';
    el.fKey.value = '';
    el.fBase.value = '';
    el.fModel.value = '';
    el.fExpires.value = '';
    el.fNote.value = '';
    el.modelStatus.textContent = '';
    el.modelList.innerHTML = '';
    el.saveBtn.textContent = '保存';
    updateProviderFields();
    el.modal.classList.remove('hidden');
    setTimeout(() => el.fKey.focus(), 60);
  }

  function openEdit(id) {
    const k = S.keys.find((x) => x.id === id);
    if (!k) return;
    editingId = id;
    el.modalTitle.textContent = '编辑密钥';
    el.fProvider.disabled = true;
    el.fProvider.value = k.providerId;
    el.fLabel.value = k.label || '';
    el.fKey.value = '';
    el.fKey.placeholder = '留空表示不修改';
    el.fBase.value = k.baseUrl || '';
    el.fModel.value = k.model || '';
    el.fExpires.value = k.expiresAt || '';
    el.fNote.value = k.note || '';
    el.modelStatus.textContent = '';
    el.modelList.innerHTML = '';
    el.saveBtn.textContent = '保存修改';
    el.providerHint.textContent = providerOf(k.providerId).freeForm || '';
    el.keyHint.textContent = '不修改就留空；修改后保存会清空上次测试结果。';
    el.modal.classList.remove('hidden');
    setTimeout(() => el.fLabel.focus(), 60);
  }

  function closeModal() {
    el.modal.classList.add('hidden');
    editingId = null;
  }

  async function saveForm(ev) {
    ev.preventDefault();
    const provider = providerOf(el.fProvider.value);
    const payload = {
      providerId: el.fProvider.value,
      label: el.fLabel.value.trim(),
      baseUrl: el.fBase.value.trim(),
      model: el.fModel.value.trim(),
      expiresAt: el.fExpires.value,
      note: el.fNote.value.trim(),
    };
    try {
      el.saveBtn.disabled = true;
      el.saveBtn.textContent = '保存中…';
      if (editingId) {
        const key = el.fKey.value.trim();
        if (key) payload.key = key;
        await api('/api/keys/' + encodeURIComponent(editingId), {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        toast('已保存修改');
      } else {
        const key = el.fKey.value.trim();
        if (!provider.keyless && !key) {
          toast('请填写 API Key', 'warn');
          el.fKey.focus();
          return;
        }
        payload.key = key;
        await api('/api/keys', { method: 'POST', body: JSON.stringify(payload) });
        toast('已添加密钥，建议点“测试”验证');
      }
      closeModal();
      await load();
      if (currentTab !== 'keys' && currentTab !== 'overview') switchTab('keys');
    } catch (e) {
      toast(e.message, 'bad');
    } finally {
      el.saveBtn.disabled = false;
      el.saveBtn.textContent = editingId ? '保存修改' : '保存';
    }
  }

  async function fetchModels() {
    try {
      el.fetchModels.disabled = true;
      el.fetchModels.textContent = '拉取中…';
      el.modelStatus.textContent = '';
      const body = {
        providerId: el.fProvider.value,
        baseUrl: el.fBase.value.trim(),
        key: el.fKey.value.trim(),
      };
      if (editingId && !body.key) body.id = editingId;
      const data = await api('/api/preview-models', { method: 'POST', body: JSON.stringify(body) });
      el.modelList.innerHTML = data.models.map((m) => `<option value="${esc(m)}"></option>`).join('');
      el.modelStatus.textContent = `已拉取 ${data.count} 个模型${data.count > data.models.length ? '（仅显示前 500 个）' : ''}`;
      if (!el.fModel.value && data.models.length) el.fModel.value = data.models[0];
      toast(`拉取到 ${data.count} 个模型`);
    } catch (e) {
      el.modelStatus.textContent = '拉取失败：' + e.message;
      toast('拉取模型失败：' + e.message, 'bad');
    } finally {
      el.fetchModels.disabled = false;
      el.fetchModels.textContent = '拉取模型';
    }
  }

  // ---------- 动作 ----------
  function switchTab(name) {
    currentTab = name;
    renderTabs();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function actionTest(id, btn) {
    try {
      if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner"></span>测试中';
      }
      const data = await api('/api/keys/' + encodeURIComponent(id) + '/test', { method: 'POST', body: '{}' });
      await load();
      const r = data.result;
      if (r.ok) toast(`可用 · ${r.latencyMs} ms${r.model ? ' · ' + r.model : ''}`);
      else toast('测试失败：' + r.message, 'bad');
    } catch (e) {
      toast('测试失败：' + e.message, 'bad');
      await load();
    }
  }

  async function actionBalance(pid, btn) {
    try {
      if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner"></span>查询中';
      }
      const data = await api('/api/providers/' + encodeURIComponent(pid) + '/balance', { method: 'POST', body: '{}' });
      await load();
      const r = data.result;
      if (r.ok) {
        const unit = r.unit || '';
        const suffix = unit.length > 1 ? ' ' + unit : '';
        toast(`余额：${unit.length > 1 ? '' : unit}${formatNum(r.available)}${suffix}`);
      } else {
        toast('余额查询失败：' + r.message, 'bad');
      }
    } catch (e) {
      toast('余额查询失败：' + e.message, 'bad');
      await load();
    }
  }

  async function actionBalanceAll(btn) {
    try {
      if (btn) {
        btn.disabled = true;
        btn.innerHTML = '<span class="spinner"></span>刷新中';
      }
      const data = await api('/api/balances/refresh', { method: 'POST', body: '{}' });
      await load();
      const ok = data.results.filter((r) => r.ok).length;
      const fail = data.results.length - ok;
      toast(`余额刷新完成：${ok} 个成功${fail ? '，' + fail + ' 个失败' : ''}`, fail ? 'warn' : '');
    } catch (e) {
      toast('刷新失败：' + e.message, 'bad');
      await load();
    }
  }

  async function actionReveal(id) {
    try {
      const data = await api('/api/keys/' + encodeURIComponent(id) + '/reveal', { method: 'POST', body: '{}' });
      if (!data.key) return toast('该渠道没有保存密钥', 'warn');
      revealed.set(id, data.key);
      renderKeys();
      toast('已显示，注意不要截图外传');
    } catch (e) {
      toast(e.message, 'bad');
    }
  }

  async function actionCopy(id) {
    let key = revealed.get(id);
    try {
      if (!key) {
        const data = await api('/api/keys/' + encodeURIComponent(id) + '/reveal', { method: 'POST', body: '{}' });
        key = data.key;
        if (key) revealed.set(id, key);
      }
      if (!key) return toast('该渠道没有保存密钥', 'warn');
      const ok = await copyText(key);
      toast(ok ? '已复制到剪贴板' : '复制失败，请点“显示”手动复制', ok ? '' : 'warn');
      if (ok) renderKeys();
    } catch (e) {
      toast(e.message, 'bad');
    }
  }

  async function actionDelete(id) {
    const k = S.keys.find((x) => x.id === id);
    const name = k ? providerOf(k.providerId).name + (k.label ? ' · ' + k.label : '') : '该密钥';
    if (!window.confirm(`确定删除「${name}」？此操作不可恢复。`)) return;
    try {
      await api('/api/keys/' + encodeURIComponent(id), { method: 'DELETE' });
      revealed.delete(id);
      toast('已删除');
      await load();
    } catch (e) {
      toast(e.message, 'bad');
    }
  }

  async function actionCheckin(providerId) {
    try {
      const data = await api('/api/checkins/' + encodeURIComponent(providerId) + '/toggle', { method: 'POST', body: '{}' });
      await load();
      toast(data.today ? `已打卡，连续 ${data.streak} 天` : '已取消今日打卡');
    } catch (e) {
      toast(e.message, 'bad');
    }
  }

  // ---------- 事件 ----------
  el.tabs.addEventListener('click', (ev) => {
    const btn = ev.target.closest('button[data-tab]');
    if (btn) switchTab(btn.dataset.tab);
  });

  el.addBtn.addEventListener('click', () => openAdd(S?.providers?.[0]?.id));

  el.form.addEventListener('submit', saveForm);
  el.fProvider.addEventListener('change', () => updateProviderFields());
  el.fetchModels.addEventListener('click', fetchModels);
  el.cancelBtn.addEventListener('click', closeModal);
  el.modalClose.addEventListener('click', closeModal);
  el.modal.addEventListener('click', (ev) => { if (ev.target === el.modal) closeModal(); });
  el.taskForm.addEventListener('submit', saveTask);
  el.tProvider.addEventListener('change', applyTaskProviderPreset);
  el.taskCancelBtn.addEventListener('click', closeTaskModal);
  el.taskModalClose.addEventListener('click', closeTaskModal);
  el.taskModal.addEventListener('click', (ev) => { if (ev.target === el.taskModal) closeTaskModal(); });
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    if (!el.modal.classList.contains('hidden')) closeModal();
    if (!el.taskModal.classList.contains('hidden')) closeTaskModal();
  });

  document.querySelector('main').addEventListener('click', async (ev) => {
    const target = ev.target.closest('[data-action]');
    if (!target) return;
    const action = target.dataset.action;
    const id = target.dataset.id;
    const pid = target.dataset.pid;
    const tid = target.dataset.tid;
    if (action === 'test') return actionTest(id, target);
    if (action === 'balance') return actionBalance(pid, target);
    if (action === 'balance-all') return actionBalanceAll(target);
    if (action === 'edit') return openEdit(id);
    if (action === 'del') return actionDelete(id);
    if (action === 'reveal') return actionReveal(id);
    if (action === 'copy') return actionCopy(id);
    if (action === 'hide') { revealed.delete(id); renderKeys(); return; }
    if (action === 'checkin') return actionCheckin(pid);
    if (action === 'add-provider') { openAdd(pid); return; }
    if (action === 'add-task') { openTaskAdd(); return; }
    if (action === 'add-task-provider') { openTaskAdd(pid); return; }
    if (action === 'run-task') return actionRunTask(tid, target);
    if (action === 'edit-task') return openTaskEdit(tid);
    if (action === 'del-task') return actionDeleteTask(tid);
    if (action === 'toggle-task') return actionToggleTask(tid);
    if (action === 'reveal-task') return actionRevealTask(tid);
    if (action === 'copy-task-cookie') return actionCopyTaskCookie(tid);
    if (action === 'hide-task') { revealedCookies.delete(tid); renderTasks(); return; }
    if (action === 'filter') {
      providerFilter = target.dataset.group;
      renderProviders();
      return;
    }
    if (action === 'copybase') {
      const p = providerOf(pid);
      const ok = await copyText(p.baseUrl);
      toast(ok ? '已复制 Base URL' : '复制失败', ok ? '' : 'warn');
      return;
    }
    if (action === 'goto-alerts') { switchTab('alerts'); return; }
  });

  // 启动
  load().then(() => {
    if (S) {
      populateProviderSelect();
      populateTaskProviderSelect();
    }
  });
})();
