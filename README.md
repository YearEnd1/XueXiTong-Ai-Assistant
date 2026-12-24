# 学习通 AI 自动答题助手 / Chaoxing AI Auto Answer Assistant

一个 Edge（Chromium）浏览器扩展：自动识别**学习通 / 超星**（chaoxing.com / chaoxing.cn / xueyinonline.com / *.edu.cn）的作业、考试、测验答题页面，提取题目后调用你配置的大模型 API 生成答案，支持预览后回填、**答案检测**（二次核验 + 不一致单题重答），可选自动交卷。

A Chromium (Edge) browser extension that auto-detects **Chaoxing** answer pages, extracts questions, and asks your configured LLM API for answers. It supports preview-then-fill, **answer verification** (re-answer mismatched questions), and optional auto-submit.

> **Microsoft Edge 加载项商店已上架**：[点击安装「学习通 AI 自动答题助手」](https://microsoftedge.microsoft.com/addons/detail/adflghbikboheadlnldkdbnleaeaefll)（版本 v1.4.5）
>
> **Available on Microsoft Edge Add-ons**: [Install Chaoxing AI Auto Answer Assistant](https://microsoftedge.microsoft.com/addons/detail/adflghbikboheadlnldkdbnleaeaefll)

---

## 功能特性 / Features

- **自动识别答题页 / Auto page detection**：作业、考试、测验等容器；支持单选、多选、判断、填空（含多空）、简答。
- **OpenAI 兼容 / Anthropic Claude 双协议**：DeepSeek、OpenAI GPT-6.x、通义千问 Qwen、智谱 GLM、Kimi、Gemini、Claude、Grok、免密网关与 WorkBuddy 等预设；也支持自定义第三方网关（Base URL + 附加请求头），接口协议可选 `OpenAI 兼容` 或 `Anthropic Claude`。
- **模型探测 + 下拉选择（v1.4.0）**：设置页「模型」改为下拉框，不再手填；点「探测模型」从当前端点拉取可用模型列表，自动填入下拉框供选择（探测失败会给出明确原因）。
- **免密网关 / Key-free gateways**：OpenCode Zen 与 Kilo 公开免费车道预设（有配额与地区限制）。
- **WorkBuddy 渠道 / WorkBuddy lane**：接入腾讯 Copilot（CodeBuddy / WorkBuddy）模型，使用自己的登录令牌与积分。
- **悬浮面板 / Floating panel**：Shadow DOM 隔离样式；全页面可拖动（已钳制在视口内）；答题页自动识别。
- **智能显示 / 网页屏蔽（v1.4.0）**：默认只在学习通 / 超星域名，或识别到答题页的网站（含 `*.edu.cn` 上的答题页）自动弹出悬浮窗，普通网页不再误弹；面板标题栏点「⊘」即可屏蔽当前网站（含子域名），之后刷新或再次访问都不再弹出；误点可点提示条里的「撤销」立即恢复，也可在设置页「已屏蔽网站」列表里取消屏蔽；关闭「智能显示」可恢复旧版全站常驻。
- **低置信度保护与重试（v1.4.5）**：模型给出的置信度低于阈值时该题不会被自动填写，面板会列出模型给该题的答案并标注「置信度过低未填写」；点面板「重试」、单题「重试」或提示条上的「重试」，会让模型对未填写 / 未生成 / 填写失败的题重新作答并**输出最可能的答案**。
- **输出结果可复制（v1.4.5）**：悬浮窗结果区支持鼠标选中文本；每题行带「复制」（复制该题答案），结果区右上角有「复制全部」（每行一题 `题号. 答案`）与「文本」按钮（切换为纯文本整段视图并自动全选，作为剪贴板 API 不可用时的兜底）。
- **粘贴解锁（v1.4.5）**：默认自动屏蔽网页自带的「禁止粘贴」限制——在 window 捕获阶段截断页面对可编辑元素（含同源 UEditor iframe 编辑器）paste 事件的拦截，不调用 preventDefault，浏览器默认粘贴照常生效。悬浮窗底部「粘贴:开/关」可临时切换，设置页「自动屏蔽禁止粘贴」可全局开关（默认开启）。
- **题目识别修复（v1.4.6）**：修复章节测验中部分题目被漏识别、选项缺失的问题——学习通新版自定义选项行（`li[role="checkbox"/"radio"]`，无原生 input）按语义识别；选项文本以英文单词（如 Unicode / ASCII / JPEG）或全角括号开头的选项不再被过滤，选项前缀字母也能正确剥离；外层 `div.singleQuesId` 与 `div[id^="question"]` 同时命中时不再丢失强特征标记。
- **填空题回填修复（v1.4.7）**：学习通作业「填空题」的 UEditor 富文本编辑器改为通过外链的主世界桥（`window.UE.getEditor(name).setContent` + `sync` 同步回隐藏 `textarea`）写入，兼容「第N空：」的 `.blankItemDiv` 结构、多种 UEditor iframe（如 `id="ueditor_0"`）及多空一一对应；UE 实例不可用时回退为直接写可见编辑区 iframe，并同步隐藏 `textarea`。清空时同样同步清空编辑器与输入框。
- **图片题干与图片选项（v1.4.7）**：回顾页等页面的题干图片、各选项图片（优先 `data-original` / `original` 原图）可被提取并随题目序列化；开启「启用视觉模型」后，OpenAI 兼容协议发送 `image_url` 多模态内容块、Anthropic 协议发送 `image` 内容块，并在文本里附带「图片顺序说明」（第几题题干图 / 选项 X 的图片），同时修复图片题缓存键与回顾页答案/解析区图片误识别。关闭视觉开关时不发送图片。
- **悬浮窗跨 iframe 托管（v1.4.8）**：章节测验等把题目放在子 iframe 的页面，真实悬浮窗改挂到顶层窗口渲染，拖动边界以浏览器视口为准，不再被 iframe 的视口裁剪/限制在框内；面板与题目子框架之间经后台中继双向同步按钮、结果、粘贴开关与屏蔽/撤销。若顶层没有内容脚本（如跨站 iframe），自动回退为子框架本地挂载。面板与 toast 挂到文档根元素 `<html>`（而不是 `<body>`），并在挂载后及面板尺寸变化（`ResizeObserver`）时重新按顶层视口钳制位置：既避免学习通页面给 `body` 加 `transform`/`zoom` 后 `position:fixed` 失效、悬浮窗随页面滚动跑出视口，也避免旧 iframe 内保存的 `uiPos` 大坐标把面板放到顶层视口之外（表现为“悬浮窗不见了”）。
- **多 iframe 题目聚合（v1.4.9）**：章节作业等页面把多个题目区分别放在跨域子 iframe（如 `mooc2-ans.chaoxing.com`）时，后台把同一标签页内所有子框架识别到的题目按框架顺序汇总为一份全局题单，顶层悬浮窗显示总题数；「AI 答题 / 重试」用完整题单请求模型并按全局题号回填到对应子框架，「应用 / 清空 / 交卷 / 识别 / 屏蔽」也统一从顶层面板驱动，不再只识别第一个或多个子框架里的一部分题目。
- **答案检测 / Answer verification**（v1.2.0）：首次回答后独立二次核验，不一致的题目单独重新回答（可在设置页 / 弹窗中开关）。
- **安全默认 / Safe defaults**：预览优先（不自动回填）、自动交卷关闭、自动识别开启、答案缓存开启。
- **自动跳转下一章节 / Auto next chapter**（v1.3.0）：交卷成功后自动点击「下一章节/下一节」入口进入下一章答题页（可在设置页 / 弹窗开关）。
- **总开关 / Master switch**（v1.3.1）：弹窗与设置页均有一键总开关，关闭后 AI 答题、回填、交卷全部暂停，再次开启恢复原开关状态。
- **视觉模型 / Vision**：图片题可在设置页开启「启用视觉模型」并选择 vision 预设。

---

## 安装 / Installation

### 方式一：从 Microsoft Edge 加载项商店安装（推荐）

打开 [学习通 AI 自动答题助手 - Microsoft Edge 加载项](https://microsoftedge.microsoft.com/addons/detail/adflghbikboheadlnldkdbnleaeaefll)，点击 **获取** 即可安装。

### 方式二：从源码加载（开发者 / 离线安装）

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

## 低置信度、重试与复制 / Low Confidence, Retry & Copy (v1.4.5)

- **阈值**：设置页「最低置信度 (低于此值的答案不填写，0-1)」默认 `0`（不启用跳过）；调到 `0.5 ~ 0.7` 即可启用低置信度保护。模型没有返回 `confidence` 时按 `0.8` 处理。
- **置信度过低不填写但给出提示**：预览模式下，该题以灰色行显示模型原答案与「置信度 0.30 低于阈值 0.60，未填写」，状态栏显示「N 题置信度过低未填写，可点「重试」」，toast 也带「重试」按钮；关闭预览自动回填时同样跳过该题，状态显示「其中置信度过低 N 题」。
- **一键 / 单题重试**：点面板「重试」（重试全部未填 / 失败题）、某题行右侧「重试」（只重发该题）、或提示条/toast 上的「重试」，都会在请求中附加指示，要求模型对置信度不足的题也必须给出一个最可能的答案。重试后的题目标注「已重试：采用最可能答案（原因）」；预览模式下变为蓝色待应用，核对后点「应用」；自动回填模式下会立即自动重新填写。
- **复制**：结果区支持鼠标拖动选中后 Ctrl+C；每题行「复制」复制该题答案；「复制全部」复制全部结果为 `题号. 答案` 的 8 行文本；「文本」切换为纯文本整段视图（自动全选该文本），适合剪贴板 API 被站点禁用或需要整段复制时使用。

---

## 粘贴解锁 / Paste Unlock (v1.4.5)

- **解决什么**：学习通等答题页常通过 `beforepaste` / `paste` / `onpaste` 监听阻止把文字粘贴进填空、简答编辑器（含 UEditor 的 iframe 编辑器）。扩展把主世界脚本 `src/content/paste-main.js` 注入页面，在事件路径最前端的 `window` 捕获阶段对「可编辑目标」调用 `stopImmediatePropagation()`，截断页面后续的拦截处理器；不调用 `preventDefault()`，所以浏览器默认粘贴照常把剪贴板内容写入编辑器。
- **覆盖范围**：`textarea`、文本类 `input`、`contenteditable` 元素，以及同源 iframe（如 UEditor 的 `edui-body-frame`）内的编辑器；非可编辑区域不受影响。
- **开关**：面板底部「粘贴:开 / 粘贴:关」一键切换，立即生效并写入配置 `unlockPaste`；设置页「悬浮窗与网页屏蔽」区的「自动屏蔽禁止粘贴」为全局开关，默认开启；屏蔽的网站不启用粘贴解锁。
- **限制**：跨域 iframe 编辑器无法注入；个别站点若在同一 window 更早注册了捕获监听仍可能拦截失败（可切换一次开关或刷新页面重试）；仅对允许插入脚本的页面有效。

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
| 置信度过低没有填写 | 这是低置信度保护：在设置页把「最低置信度」调低或设为 0；或点面板 / 提示条上的「重试」让模型输出最可能答案 |
| 点「复制」没反应 | 改用「文本」视图手动全选复制（扩展已在剪贴板 API 不可用时自动尝试 `execCommand('copy')` 兜底） |
| 答题页粘贴不进去 | 确认面板底部显示「粘贴:开」且设置页「自动屏蔽禁止粘贴」已勾选；可点「粘贴:关」再点回「粘贴:开」重新注入；跨域 iframe 编辑器无法支持 |

---

## 隐私 / Privacy

完整隐私政策见 [PRIVACY.md](./PRIVACY.md)。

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
- `node test/smoke.mjs`：纯逻辑冒烟测试（解析、缓存键、判断题映射、答案比较器、预设完整性、屏蔽站点归一化、模型探测 `probeModels` 的端点 / 请求头 / 解析 / 错误处理、v1.4.5 的 `unlockPaste` 配置归一化与重试提示词、v1.4.8 版本号检查、图片缓存键、OpenAI / Anthropic 多模态请求体与图片提示词）。
- `node test/extractor-regression.mjs`：识别回归测试（需本机 Edge，不联网）；用合成的学习通新版章节测验 DOM 覆盖外层 `singleQuesId` 强特征标记、无原生 input 的 `li[role]` 选项行、英文单词/全角括号开头选项及前缀剥离，以及回顾页图片题干 / 图片选项识别与答案解析区排除。
- `node test/ue-fill-regression.mjs`：填空题 UEditor 回填回归（需本机 Edge，加载真实扩展、本机静态页，不联网）；覆盖「第N空」结构、主世界 `UE.getEditor` 桥接、`setContent`+`sync` 写回隐藏 textarea、UE 缺失时 iframe 兜底并同步，以及清空流程。
- `node test/panel-shell-regression.mjs`：悬浮窗跨 iframe 托管回归（需本机 Edge，加载真实扩展、本机静态页，不联网）；覆盖顶层挂载且可拖出 iframe、顶层按钮/粘贴开关/屏蔽与撤销往返，以及顶层无内容脚本时回退子框架本地挂载。
- `node test/multi-frame-regression.mjs`：多 iframe 题目聚合回归（需本机 Edge，加载真实扩展、本机静态页，不联网）；顶层无题、3 个跨域子 iframe 各 5 题，验证聚合显示 15 题、一次请求含全部 1–15 题、按全局题号把答案分发回填到各子框架、清空 / 屏蔽 / 撤销全链路。
- `test/cdp-*.mjs` + `test/serve.js`：基于 CDP 的浏览器回归（需本机 Edge；详见测试脚本注释）。
- 版本历史：v1.0 基础答题  |  v1.1 悬浮窗常驻/识别修复  |  v1.2 多空填空修复 + 答案检测  |  v1.2.1 Qwen 预设扩充  |  v1.3.0 交卷后自动跳转下一章节（可开关）  |  v1.3.1 总开关（一键暂停全部功能）  |  v1.3.2 总开关滑动样式 + 悬浮面板开关 + 学习通作业/考试填空题回填修复（UEditor/第N空结构）  |  v1.3.3 学习通 UEditor 桥接修复（事件冒泡 + 隐藏输入框同步 + 触发自动保存）  |  v1.3.4 悬浮窗重复弹出修复（多框架/扩展重载残留，每标签页只保留一个面板）  |  v1.3.5 解析容错（截断数组修复 + 键值映射 + 重试自动抬高 max_tokens）  |  v1.3.6 HTML 误返回识别（API 地址填成网站时自动补 /v1 重试并给出明确提示）  |  v1.3.7 悬浮窗不显示修复（仲裁前探活清理死框架、隐藏 iframe 不再抢归属）  |  v1.4.0 网页智能显示与一键屏蔽/撤销（⊘、已屏蔽网站管理） + OpenAI 兼容 / Anthropic Claude 双协议 + 模型探测与下拉选择 + 设置页布局修复  |  v1.4.5 低置信度不填写提示与重试（输出最可能答案）+ 输出结果复制（单题/全部/纯文本视图）+ 粘贴解锁（自动屏蔽禁止粘贴，面板/设置可开关）  |  v1.4.6 修复章节测验漏识别题目与选项（学习通新版自定义选项行按语义识别；英文/全角括号开头选项与前缀剥离修复；外层强特征容器标记修复）  |  v1.4.7 填空题 UEditor 回填修复（主世界桥 + 可见编辑区兜底同步）+ 图片题干/图片选项识别与多模态视觉发送  |  v1.4.8 悬浮窗跨 iframe 托管（真实面板挂顶层，可拖出 iframe 不再被裁剪；顶层无脚本自动回退子框架本地；面板改挂 `<html>`、挂载后与尺寸变化时重新钳制视口，修复 body transform 随滚动消失及旧 iframe 大坐标 uiPos 跑出屏幕）  |  v1.4.9 多 iframe 题目聚合（把同一标签页跨域子 iframe 的题目按框架顺序合并为全局题单，AI 答题 / 重试一次请求完整题单，应用 / 清空 / 交卷 / 屏蔽由顶层面板统一驱动并回填到对应子框架）

---

## 许可证 / License

[MIT](./LICENSE)  2026
