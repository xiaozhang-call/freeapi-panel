# FreeAPI 控制台

把找得到的免费大模型 API 渠道收进一个本地面板：**存 Key、测连通、记每日额度、看到期提醒**。
纯本机运行，零依赖（Node.js 内置模块），默认只监听 `127.0.0.1`。

> 本工具**不做自动注册、不绕过验证码、不批量刷号**。
> 支持用**你自己账号的 Cookie（CK）**配置每天自动签到；平台规则与封号风险请自行判断。

---

## 启动

```bash
cd /root/workspace/freeapi-panel
./start.sh
# 或
node server.mjs
```

启动后打开浏览器访问：

```
http://127.0.0.1:8787
```

换端口：

```bash
PANEL_PORT=8788 node server.mjs
```

---

## 功能

| 模块 | 说明 |
|---|---|
| **密钥管理** | 每个 Key 记录渠道、备注名、Base URL、模型、到期日、备注；默认只显示掩码，点“显示/复制”才取回明文。 |
| **连通测试** | 真实请求上游 `/models`，有模型时再发一次 8 token 的最小对话；自动换第二个模型重试，返回耗时与可用模型数。 |
| **渠道目录** | 预置 45 个渠道：20 个免费 API + 24 个签到领积分/余额平台；含免费形式、限制、绑卡/手机号要求、注册与文档链接。 |
| **签到平台目录** | 25 个支持每日签到/登录领积分或 API 余额的平台，标注“产品内 / API 余额”，可一键预置签到任务或打开签到页。 |
| **每日打卡** | 对按天重置免费额度的渠道做本地打卡记录，连续天数统计；纯手动记录。 |
| **CK 自动签到** | 保存你自己账号的 Cookie，按每天指定时间自动请求一次签到接口，记录结果、识别 CK 失效。 |
| **余额 / 积分** | 在「签到」页显示各平台剩余额度，并在概览按币种汇总；支持 New-API 中转站、魔搭魔粒、硅基流动、OpenRouter、智谱、AMD 每日额度等。 |
| **提醒** | 未测试、测试失败、超过 7 天未复测、7 天内到期/已过期、今日未打卡、自动签到失败、余额查询失败、余额耗尽。 |
| **模型拉取** | 编辑或新增密钥时可从上游拉取 `/models`，填进模型输入框的候选列表。 |

界面适配手机竖屏：顶部标签分五个页面（概览 / 密钥 / 渠道 / 签到 / 提醒），统计卡片和密钥卡片都是纵向排列。

---

## CK 自动签到怎么用

“签到”页可以添加 CK（Cookie）签到任务，每天在指定时间自动执行：

1. 浏览器登录平台，打开签到页；
2. 开发者工具 → Network，点一次“签到”，复制那条请求；
3. 在面板填写：签到 URL、Cookie、请求头（JSON）、请求体、成功/失败关键字；
4. 先点“立即签到”验证，成功后勾选启用，之后每天到点自动跑。

说明与限制：

- **只支持你自己账号**：CK 是你手动提供的登录凭证。
- **不猜接口**：面板不会自动发现各平台的签到接口，需要你粘贴一次真实请求。
- **不绕过验证码**：需要验证码、滑块或人机验证的平台无法自动完成，会直接失败。
- **需保持面板运行**：定时器在面板进程里，面板停了不会执行；下次启动时会补跑当天已过点、且今天还没跑过的任务。
- **CK 会过期**：响应命中“未登录 / 登录失效”等关键字会标记失败并提醒，重新粘贴 CK 即可。
- **风险自担**：自动化可能违反部分平台条款，可能触发风控或封号，请自行判断。
- 自定义请求头里不用写 `Cookie`，面板会单独加上去。
- 选择带“签到”标记的平台时，会自动填好签到 URL（New-API 常见 `POST /api/user/checkin`）和成功关键字；New-API 站点用 Cookie 登录通常还需加 `new-api-user` 请求头（用户 ID），或用站点访问令牌作 Bearer。
- 很多官方积分平台（豆包、TRAE、MiniMax Code 等）只能在客户端签到，没有公开接口；面板提供入口和记录，无法直接自动签。
- 魔搭 ModelScope：推荐在控制台创建 `ms-` 开头的访问令牌，直接填进 CK 字段再执行 `GET /api/v1/users/login/info`（该接口本身触发每日魔粒签到，幂等）。

---

## 余额 / 积分查询

「签到」页的「签到领积分 / API 余额」里，每个平台卡片显示当前余额；有凭据（密钥或签到任务 Cookie）的平台会带「查余额」按钮，顶部有「刷新全部余额」。概览页另有按单位的汇总。

| 渠道 | 接口 | 字段 | 单位 |
|---|---|---|---|
| 魔搭 ModelScope | `GET /openapi/v1/magicubes/balance` | available_balance / total_balance / frozen_amount | 魔粒 |
| 硅基流动 | `GET /v1/user/info` | totalBalance / totalUsage | ¥ |
| OpenRouter | `GET /api/v1/credits` | total_credits − total_usage | $ |
| 智谱 BigModel | `GET /api/biz/account/query-customer-account-report` | availableBalance / totalSpendAmount | ¥ |
| New-API 系中转站 | `GET /api/user/self` → 回退 `GET /api/usage/token/`，除数取 `/api/status` 的 quota_per_unit | quota / total_available / total_granted | $ 或 ¥ |

说明：

- New-API 的 `/api/user/self` 需要**账号访问令牌**，普通 `sk-` API Key 只能读令牌额度（会自动回退到 `/api/usage/token/`）。
- 余额只在点击「查余额」或「刷新全部余额」时查询，不会定时轮询；不会为了刷新余额而产生对话请求。
- 凭据取用顺序：该平台已保存的 API 密钥优先，其次是签到任务里的 Cookie；有 Cookie 的 New-API 站点会用 Cookie 登录态加 `new-api-user` 头读账号余额。
- 币种/单位不同不会强行相加：概览按 ¥、$、魔粒分别汇总。
- 查询失败会显示原因（HTTP 状态或接口提示），不猜测数值。

---

## 数据与安全

- 状态文件：`data/state.json`，目录权限 `700`、文件权限 `600`。
- 密钥与 CK 只存在本机，不会上传到任何地方；本面板没有云端服务。
- 服务端只监听 `127.0.0.1`，不对外网开放。
- 页面每次启动生成一次性会话令牌并写进 HTML，`/api/*` 必须携带 `X-Panel-Token`，防止其他网页跨站调用本机接口。
- 不提供“批量导出所有密钥/CK”接口；需要时逐条显示/复制。
- 密钥和 CK 在界面默认掩码显示；点了“显示”后请勿截图或外传。
- 建议不要把 `data/state.json` 提交到 Git 或同步到公共网盘。

---

## 预置免费渠道（2026-12 核对，额度变化快，以官网为准）

### 海外官方

| 渠道 | 免费形式 | 关键限制 |
|---|---|---|
| Google AI Studio (Gemini) | 免绑卡免费层 | 按项目限流，控制台查看；免费层数据可能用于改进产品 |
| Groq | Free plan | 按组织限流，示例 10 RPM / 100 RPD；速度很快 |
| GitHub Models | 免费层 | 用 GitHub PAT 当 Key，需 Models 权限 |
| NVIDIA NIM | 永久免费 | 需手机号验证，约 40 RPM，高峰易超时 |
| Mistral AI | Free 模式 | 测试/原型限流，控制台查看 |
| Cerebras | $5 试用额度 | 需验证支付方式，30 天有效 |
| Hugging Face Router | 每月 $0.10 | 额度很小，只适合测试 |

### 聚合网关

| 渠道 | 免费形式 | 关键限制 |
|---|---|---|
| OpenRouter | `:free` 模型 | 20 RPM、50 次/日；累计充值 $10 后 1000 次/日 |
| Numes | 按量计费 + `:free` 免费端点 | USD/BTC 分开记账；`:free` 只路由零价端点，无免费端点返回 404 且不计费；管理密钥 `mk-` 可查余额 |
| Kilo Gateway | 免费模型免注册免 Key | 匿名 200 次/小时/IP；免费模型会训练数据 |
| AIHubMix | 10 次试用；充值 $1 后每日 100 次 | 免费模型共享额度 |

### 国内平台

| 渠道 | 免费形式 | 关键限制 |
|---|---|---|
| 智谱 BigModel | GLM Flash 永久免费 | 仅 Flash 小模型免费，限速 |
| 硅基流动 SiliconFlow | 9B 及以下永久免费 | 大模型按量计费 |
| 魔搭 ModelScope | 每日免费额度 | 全站共享约 2000 次/日，需阿里云实名 |
| 阿里云百炼 DashScope | 新用户各模型免费额度 | 需阿里云实名 |
| 火山方舟 Ark | 豆包 Lite 每日 200 万 token | 需实名，模型常用推理接入点 ID |
| 百度千帆 | ERNIE-Speed/Lite 永久免费 | QPS 限 1，需实名 |

### 小型网关（谨慎）

| 渠道 | 免费形式 | 风险 |
|---|---|---|
| xKiro AI | 免费档约 5M token/日 | 名单波动很大 |
| BeatAPI | 限时免费，每日 2000 次 | 未充值仅 1 次/分钟，新站无 SLA |
| BazaarLink | 免费模型池 | 每日 60 加权单位，名单轮换快 |
| Zro (MoonMath) | Free 档每日额度 | 数值未公开，一人一号 |

> 详细字段（Base URL、注册入口、文档、核对日期）都在面板“渠道”页里。
> 这些信息来自公开资料与官方页面，**不构成可用性承诺**，使用前请点“测试”并到官网二次确认。

---

## 签到领积分 / API 余额平台（2026-12 核对）

### 官方 / 产品内积分

| 平台 | 每日奖励 | 说明 |
|---|---|---|
| 秒悟 Meoo | 每日登录 500–2000 积分 | 产品内使用，按套餐 |
| WorkBuddy | 每日 100 积分 | 客户端 |
| WPS 灵犀 | 100 智点，连续第 7 天起 200 | 产品内 |
| 商汤小浣熊 | 每日 300 积分 | 需手动领取并验证 |
| 豆包（电脑版） | 每日 200 额度 | 客户端 |
| 腾讯 ima | 每日 50 算力 | 客户端 |
| MiniMax Code | 每日 400 积分 | 客户端 |
| TRAE | 每日 100 积分 | 客户端 |
| Qoder | 每天 10:00 领 100 Credits | 客户端、限个人账号 |
| 扣子 Coze | 每日签到积分 | 客户端 / 活动 |
| AMD Radeon Cloud | 每日积分（0 点重置） | **有 OpenAI 兼容 API** |
| 魔搭 ModelScope | 每日登录 200 魔粒 | **有 API**，24 小时有效 |

### 签到领 API 余额（社区中转站，谨慎）

| 平台 | 每日签到 | 备注 |
|---|---|---|
| 北洛API | $0.01–$0.10 | 签到页 `/daily-checkin`，非标准 New-API 路径 |
| Any Router | 约 $25 | 注册需 Linux.do 信任等级 ≥2 |
| COCO API | 领额度 | 注册送 ¥0.5，291 个模型 |
| 可萌中转站 | 领额度 | 42 个模型 |
| CM-API 公益站 | 领额度 | 119 个模型 |
| BER分公益站 | 领额度 | 25 个模型 |
| 月城公益站 | 领额度 | 需 Linux.do ≥1 |
| Pomelo | 领额度 | 需 Linux.do ≥1 |
| hkai | 领额度 | 需 Linux.do ≥1 |
| Huan API | 领额度 | 需 Linux.do ≥2 |
| 42 API | 领额度 | 需 Linux.do ≥2 |
| 熙数API | ¥1 | 注册送 ¥5 |
| OmniAI | $288 站内额度 | 需 Telegram 邀请码，站内额度非现金 |

> **重要提醒**：社区中转站存在跑路、掺水、降级、封号风险；不要充值大额资金，不要传个人隐私或客户数据，不要绑定主账号。中转站不等于官方渠道，额度与规则随时可能变化。签到接口多为 New-API 的 `POST /api/user/checkin`，但部分站点魔改过，需要用“立即签到”实测。
>
> 本机 2026-12-28 探测：Any Router 的 TLS 握手失败，AI Callbox 连接被拒，其余列出的中转站端点可达（未带 Key 返回 401）。

---

## 参考来源

- [awesome-free-llm-api（2026-12-10 全量复核）](https://github.com/peter123023/awesome-free-llm-api)
- [BenchLM：Free LLM API tiers（2026-12-21 读取）](https://benchlm.ai/free-tier)
- [BenchLM：Groq 免费层](https://benchlm.ai/free-tier/groq)
- [BenchLM：Google AI Studio 免费层](https://benchlm.ai/free-tier/google-ai-studio)
- [free-newapi：免费 API 中转站导航（2026-12-28 核验）](https://github.com/kirito8/free-newapi)
- [AI神器大全：Token 羊毛（每日领取清单，2026-11 核验）](https://aishenqi.net/free-tokens/)
- [FreeModel Hub：扩展渠道/每日签到说明](https://github.com/Allusiro/dsh-free-model-hub)
- [agent-auto-signin：9 款 AI 客户端签到端点](https://github.com/wang448721577/agent-auto-signin)
- [AMD Radeon Cloud 免费层说明](https://github.com/RitOnchain/awesome-free-ai-apis/blob/master/providers/amd-radeon-cloud.md)
- [Any Router 自动签到（New-API 签到端点说明）](https://github.com/millylee/anyrouter-check-in)
- 各渠道官网与官方文档（见面板“渠道”页链接）

---

## 目录结构

```
freeapi-panel/
├── server.mjs            # 零依赖 HTTP 服务 + API + 连通测试
├── package.json
├── start.sh
├── public/
│   ├── index.html
│   ├── app.js
│   └── style.css
├── data/
│   ├── providers.json    # 免费渠道目录
│   └── state.json        # 你的密钥与打卡记录（首次启动生成，600 权限）
└── README.md
```

---

## 常见问题

**能自动注册/绕过验证码吗？**
不能。批量注册账号、绕过验证码或人机检查属于滥用，通常违反平台条款，也可能涉及法律风险，这里不提供。  
**能自动签到吗？**
可以，但仅限你自己账号：需要你手动粘贴一次签到请求和 CK，面板每天帮你重放。它不会自动发现接口，也过不了验证码。

**自动签到安全吗？**
CK 等同于登录凭证，存在本机 `data/state.json`（600 权限）。拿到你手机文件系统的人可以读取它；另外自动化可能违反部分平台规则导致风控或封号。请只用于自己的账号，并自行评估风险。

**测试会消耗额度吗？**
会发一次真实请求：先读 `/models`，再用最多 8 个输出 token 发一句 “ping”。失败时会再换一个模型重试一次。建议不要频繁点。

**Key 安全吗？**
Key 存在本机 `data/state.json`（600 权限），服务只监听 127.0.0.1，接口有一次性的会话令牌校验。但要注意：这是明文落盘的本地文件，拿到你手机文件系统的人仍可读取。不要把该文件发给别人或上传公开仓库。

**想新增渠道？**
编辑 `data/providers.json`，按现有字段加一条即可，重启服务生效。字段说明：`freeForm`（免费形式）、`limits`（限制）、`cardRequired` / `phoneRequired`、`risk`（`stable` / `limited` / `caution`）、`checkin`（是否显示每日打卡）、`keyless`（是否允许不填 Key）。
