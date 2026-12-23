# 学习通 AI 自动答题助手 / Chaoxing AI Auto Answer Assistant

一个 Edge（Chromium）浏览器扩展：自动识别**学习通 / 超星**（chaoxing.com / chaoxing.cn / xueyinonline.com / *.edu.cn）的作业、考试、测验答题页面，提取题目后调用你配置的大模型 API 生成答案，支持预览后回填、**答案检测**（二次核验 + 不一致单题重答），可选自动交卷。

A Chromium (Edge) browser extension that auto-detects **Chaoxing** answer pages, extracts questions, and asks your configured LLM API for answers. It supports preview-then-fill, **answer verification** (re-answer mismatched questions), and optional auto-submit.

---

## 功能特性 / Features

- **自动识别答题页 / Auto page detection**：作业、考试、测验等容器；支持单选、多选、判断、填空（含多空）、简答。
- **OpenAI 兼容 / Anthropic Claude 双协议**：DeepSeek、OpenAI GPT-6.x、通义千问 Qwen、智谱 GLM、Kimi、Gemini、Claude、Grok、免密网关与 WorkBuddy 等预设；也支持自定义第三方网关（Base URL + 附加请求头），接口协议可选 `OpenAI 兼容` 或 `Anthropic Claude`。
- **模型探测 + 下拉选择（v1.4.0）**：设置页「模型」改为下拉框，不再手填；点「探测模型」从当前端点拉取可用模型列表，自动填入下拉框供选择（探测失败会给出明确原因）。
- **免密网关 / Key-free gateways**：OpenCode Zen 与 Kilo 公开免费车道预设（有配额与地区限制）。
- **WorkBuddy 渠道 / WorkBuddy lane**：接入腾讯 Copilot（CodeBuddy / WorkBuddy）模型，使用自己的登录令牌与积分。
- **悬浮面板 / Floating panel**：Shadow DOM 隔离样式；全页面可拖动（已钳制在视口内）；答题页自动识别。
- **智能显示 / 网页屏蔽（v1.4.0）**：默认只在学习通 / 超星域名，或识别到答题页的网站（含 `*.edu.cn` 上的答题页）自动弹出悬浮窗，普通网页不再误弹；面板标题栏点「⊘」即可屏蔽当前网站（含子域名），之后刷新或再次访问都不再弹出；误点可点提示条里的「撤销」立即恢复，也可在设置页「已屏蔽网站」列表里取消屏蔽；关闭「智能显示」可恢复旧版全站常驻。
- **答案检测 / Answer verification**（v1.2.0）：首次回答后独立二次核验，不一致的题目单独重新回答（可在设置页 / 弹窗中开关）。
- **安全默认 / Safe defaults**：预览优先（不自动回填）、自动交卷关闭、自动识别开启、答案缓存开启。
- **自动跳转下一章节 / Auto next chapter**（v1.3.0）：交卷成功后自动点击「下一章节/下一节」入口进入下一章答题页（可在设置页 / 弹窗开关）。
- **总开关 / Master switch**（v1.3.1）：弹窗与设置页均有一键总开关，关闭后 AI 答题、回填、交卷全部暂停，再次开启恢复原开关状态。
- **视觉模型 / Vision**：图片题可在设置页开启「启用视觉模型」并选择 vision 预设。

---

## 安装 / Installation

1. 下载并解压本项目（或 git clone）。
2. Edge 打开 `edge://extensions`，右上角开启 **开发者模式**。
3. 点击 **加载解压缩的扩展**，选择本项目文件夹。
4. 固定扩展图标；打开任意学习通答题页即可看到悬浮面板。

> Chromium 系浏览器（Chrome / Edge / Brave）通用；Firefox 需自行适配 manifest。

---

## 快速开始 / Quick Start

1. 打开扩展**设置页**（扩展图标  设置，或 `edge://extensions`  详细信息  扩展选项）。
2. 在「模型」下拉框直接选择模型（如 `通义千问 qwen3.5-plus`、`DeepSeek deepseek-v4-pro`、`免密网关 Zen`）；使用自建 / 第三方网关时先选接口协议（OpenAI 兼容 / Anthropic Claude）、填 Base URL 与 API Key，再点 **探测模型** 把网关返回的模型填进下拉框。
3. 需要 Key 的渠道：填写 API Key（阿里云百炼、DeepSeek、OpenAI 等在各自官网申请 `sk-`）。
4. 点 **测试连接**。若提示跨域失败，点设置页的 **申请 API 站点访问权限** 并允许该域名。
5. 打开学习通答题页  悬浮面板点 **识别**  **AI 答题**  检查答案  **应用**（回填）。
6. 可选：设置页开启 **答案检测**；谨慎使用 **自动交卷**。

---

## 模型预设 / Model Presets

| 渠道 Channel | 预设 Preset | 需要 Key | 说明 Notes |
| --- | --- | --- | --- |
| DeepSeek | deepseek-chat / deepseek-reasoner / deepseek-flash / deepseek-v4-pro |  | https://api.deepseek.com/v1 |
| OpenAI | gpt-4o-mini / gpt-4o / gpt-6.1-sol / gpt-6-astra / gpt-6-luna |  | https://api.openai.com/v1 |
| **通义千问 Qwen** | qwen-plus / qwen-max / qwen-flash / qwen-turbo / qwen3.5-plus / qwen3.5-flash / qwen-vl-plus / qwen3-vl-plus |  | 阿里云百炼 https://dashscope.aliyuncs.com/compatible-mode/v1 |
| 智谱 GLM | glm-4-flash / glm-4v-flash |  | https://open.bigmodel.cn/api/paas/v4 |
| Moonshot Kimi | moonshot-v1-8k |  | https://api.moonshot.cn/v1 |
| Google Gemini | gemini-3.1-pro-preview |  | OpenAI 兼容入口 |
| Anthropic Claude | claude-3-5-sonnet-latest / claude-opus-4-7 / claude-sonnet-4-6 |  | https://api.anthropic.com/v1 |
| xAI Grok | grok-4.7 |  | https://api.x.ai/v1 |
| 免密网关 OpenCode Zen | zen-big-pickle / zen-ling-3.1-flash-free 等 8 个 -free 预设 |  | 公开免费车道：模型池随时变化、按 session 配额（429）、部分地区 403 |
| 免密网关 Kilo | kilo-auto/free |  | 免费池自动路由；官方声明提示词可能被上游记录 |
| WorkBuddy | wb-cn-deepseek-v4.1-flash / wb-cn-deepseek-v4-pro / wb-cn-glm-5.3 / wb-cn-kimi-k3 / wb-cn-minimax-m3 / wb-global-kimi-k3 |  | 腾讯 Copilot：需自己的 WorkBuddy 登录令牌，消耗你的积分 |

自定义渠道：接口协议选 `OpenAI 兼容` 或 `Anthropic Claude`，填写任意 Base URL、API Key 与附加请求头，点「探测模型」后在下拉框选择模型（也可继续选内置预设）即可接入其他服务。

---

## 模型选择与探测 / Model Selection

- **模型下拉框**：按当前接口协议分组列出内置预设（如 `内置预设 · OpenAI 兼容`），同时显示「探测到的模型（N）」分组；选中的内置预设会自动带出对应渠道的协议与 Base URL。
- **两种协议**：`OpenAI 兼容`（`/chat/completions`）与 `Anthropic Claude`（`/v1/messages`）；选 Claude 预设会自动切换为 Anthropic 协议并带出官方端点。
- **探测模型**：设置页点「探测模型」，扩展会向 `Base URL` 发 `GET /v1/models`（地址缺 `/v1` 会自动补全）并把返回的模型 id 列表填入下拉框；WorkBuddy 渠道直接展示内置模型清单（不联网）；Zen / Kilo 免密网关用公开车道探测。
- 探测前需点设置页的「申请 API 站点访问权限」授权目标域名（自定义网关域名也要授权）；失败时会显示 HTTP 状态、非 JSON 响应或网络错误原因。

---

## 智能显示与网页屏蔽 / Smart Display & Site Blocking

- **默认只在该弹的页面弹出**：学习通 / 超星域名（chaoxing.com / chaoxing.cn / xueyinonline.com）照常自动弹出；其它网站（如 `*.edu.cn`）只有识别到题目时才弹出，普通视频 / 资料 / 空题页不再误弹。
- **一键屏蔽**：悬浮窗标题栏点「⊘」即屏蔽当前站点（同时覆盖其子域名），面板立即收起，本页与之后访问该站点都不再弹出。
- **撤回屏蔽**：屏蔽后面板位置会显示提示条，点「撤销」立即恢复；也可在设置页「已屏蔽网站」列表里点「取消屏蔽」，已打开的页面会实时恢复，无需刷新。设置页把「屏蔽后显示可撤销提示条」关掉则不显示该提示。
- **兼容旧行为**：设置页关闭「智能显示」后，悬浮窗恢复为在所有页面常驻（已屏蔽站点仍然生效）。

---

## 答案检测 / Answer Verification

**默认关闭**。开启后每批题目的流程变为：

首次回答  独立二次核验（同一批题再问一次模型）  逐题比较（忽略大小写、全半角、选项顺序）  一致则保留；不一致则该题**单独重新回答**并采纳新结果  面板标注 `答案检测：与首次回答不一致，已单独重新回答`。

- 开关位置：设置页「行为」区  **答案检测**；扩展弹窗也有快捷开关。
- 注意：开启后 API 调用量约翻倍；免费额度 / 积分渠道请按需使用。
- 核验失败或单题重答失败时保留首次答案并在面板标注原因。

---

## 常见问题 / FAQ

| 问题 | 解决 |
| --- | --- |
| 测试连接跨域失败 | 设置页点「申请 API 站点访问权限」，允许对应域名后重试 |
| 免密网关返回 403 / 429 / 400 Model is unavailable | 免费车道的模型池与配额随时变化：换一个 `-free` 预设重试；429 = 短时间请求过多（session 配额）；403 且非地区错误 = 免费层收紧，改用正式 API |
| 图片题答不了 | 换 `vision: true` 的预设（如 qwen3-vl-plus / gpt-4o）并在设置页开启「启用视觉模型」 |
| 填空题多空只填第一空 | v1.2.0 已修复（空位数识别 + 一一对应填写 + 提示词约束）；若仍异常请提交 Issue 并附页面 URL |
| 换模型后答案没变 | 关闭「答案缓存」或清空缓存（缓存键不含模型名，旧答案会被复用） |
| API 返回 400 模型名不支持 | 确认渠道支持的模型名（如 DeepSeek 账户只认 deepseek-flash / deepseek-v4-pro）：在下拉框改选其它内置预设，或点「探测模型」后从探测结果里选 |
| 普通网页也弹悬浮窗 | 点悬浮窗标题栏「⊘」屏蔽该网站；或在设置页确认「智能显示」已开启；仍有非答题页被误判可把页面 URL 提交 Issue |
| 误点「⊘」屏蔽了网站 | 点提示条里的「撤销」，或到设置页「已屏蔽网站」列表点「取消屏蔽」 |
| 探测模型失败 | 先点「申请 API 站点访问权限」授权该域名；核对 Base URL 与 API Key；HTTP 401/403 多为 Key 无效或无权限，404 可能该网关未提供 `/v1/models`（可直接选内置预设） |

---

## 隐私 / Privacy

- 所有配置与答案缓存仅存于浏览器本地 `chrome.storage.local`，卸载即清空。
- 无任何服务器、无遥测、无统计；API 请求只发往你在设置页填写的端点。
- 免费网关（Zen / Kilo）按各自官方条款处理你的题目内容，请勿发送敏感信息。

---

## 免责声明 / Disclaimer

本工具仅供学习与效率辅助。请遵守学校、课程的学术诚信规定与目标网站的服务条款；使用本工具产生的一切后果由使用者自行承担。

For study assistance only. Please follow your school's academic integrity rules and the target website's terms of service. Use at your own risk.

---

## 开发与测试 / Development

- 纯原生 JavaScript + Chrome MV3 API，无构建步骤、无第三方运行时依赖。
- `node test/smoke.mjs`：纯逻辑冒烟测试（解析、缓存键、判断题映射、答案比较器、预设完整性、屏蔽站点归一化、模型探测 `probeModels` 的端点 / 请求头 / 解析 / 错误处理）。
- `test/cdp-*.mjs` + `test/serve.js`：基于 CDP 的浏览器回归（需本机 Edge；详见测试脚本注释）。
- 版本历史：v1.0 基础答题  |  v1.1 悬浮窗常驻/识别修复  |  v1.2 多空填空修复 + 答案检测  |  v1.2.1 Qwen 预设扩充  |  v1.3.0 交卷后自动跳转下一章节（可开关）  |  v1.3.1 总开关（一键暂停全部功能）  |  v1.3.2 总开关滑动样式 + 悬浮面板开关 + 学习通作业/考试填空题回填修复（UEditor/第N空结构）  |  v1.3.3 学习通 UEditor 桥接修复（事件冒泡 + 隐藏输入框同步 + 触发自动保存）  |  v1.3.4 悬浮窗重复弹出修复（多框架/扩展重载残留，每标签页只保留一个面板）  |  v1.3.5 解析容错（截断数组修复 + 键值映射 + 重试自动抬高 max_tokens）  |  v1.3.6 HTML 误返回识别（API 地址填成网站时自动补 /v1 重试并给出明确提示）  |  v1.3.7 悬浮窗不显示修复（仲裁前探活清理死框架、隐藏 iframe 不再抢归属）  |  v1.4.0 网页智能显示与一键屏蔽/撤销（⊘、已屏蔽网站管理） + OpenAI 兼容 / Anthropic Claude 双协议 + 模型探测与下拉选择

---

## 许可证 / License

[MIT](./LICENSE)  2026
