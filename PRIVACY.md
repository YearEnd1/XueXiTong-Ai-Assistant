# 隐私政策 / Privacy Policy

**学习通AI助手**（Chaoxing AI Assistant）
生效日期：2026-12-23

本扩展由个人开发者（GitHub 用户 [YearEnd1](https://github.com/YearEnd1)）以开源项目形式提供，源代码公开在
<https://github.com/YearEnd1/XueXiTong-Ai-Assistant>。

## 中文

### 1. 我们是谁、扩展做什么
本扩展是一个学习辅助工具：在超星学习通等答题页面识别题目，并使用**你自行配置**的大模型 API 生成参考答案，供你预览、修改并决定是否回填。扩展本身不运营任何服务器。

### 2. 数据如何处理
- **页面内容**：为识别和作答，扩展会读取当前答题页上的题目文本、选项、填空/简答输入框及（仅当你在设置中启用“视觉模型”时）题目图片的地址。这些内容会被组装成请求，**仅发送到你配置的模型 API 端点**（如 DeepSeek、OpenAI、Anthropic、通义千问或你的第三方网关）。是否接收、如何保存这些内容由该模型服务提供方按其隐私政策决定，开发者不参与、不接收、不存储。
- **配置与密钥**：API 地址、API Key、模型、提示词、开关、已屏蔽网站等设置保存在你浏览器的本地存储（`chrome.storage.local`）中，不会上传给开发者。
- **答案缓存**：为加快重复题目的响应，生成过的答案会以本地缓存形式保存在 `chrome.storage.local`，可在设置页“清空题库缓存”中随时清除。
- **剪贴板**：仅当你点击面板上的“复制”或“复制全部”时，才会把答案文本写入系统剪贴板；扩展不读取剪贴板内容。
- **自动看课（v1.5.0，默认关闭）**：开启后扩展仅在本地读取课程页上的状态标记、可见的 `<video>` 元素与文档翻页按钮，把进度和运行状态保存在内存 / `chrome.storage.local` 并通过当前标签页的扩展内部消息在顶层与题目 iframe 间转发；不会把这些看课记录发送给开发者或任何外部服务器，也不会注入或请求远程脚本。
- **无追踪**：本扩展不含统计、遥测、广告或追踪代码，不向开发者或任何第三方出售、共享个人数据。

### 3. 权限用途说明
- `storage`：在本地保存上述设置与缓存。
- `tabs`：读取当前标签页信息，以便弹窗显示答题状态、向答题页发送操作指令并设置图标角标。
- 主机权限（按需申请）：仅访问你在设置页填写的模型 API 域名，用于发送答题请求与模型探测请求。
- 内容脚本（仅在 `chaoxing.com`、`chaoxing.cn`、`xueyinonline.com`、`edu.cn` 匹配页面运行）：识别答题页面并显示悬浮面板。
- 网页可访问资源（`src/content/paste-main.js`、图标）：用于在答题页解除禁止粘贴限制、显示悬浮面板图标。

### 4. 第三方服务
扩展会按你的配置调用第三方模型 API。你对这些服务的使用受其各自服务条款与隐私政策约束，请勿向不可信端点发送敏感个人信息。

### 5. 数据保留与删除
所有本地数据保存在你的浏览器中；卸载扩展或清除浏览器扩展数据即可全部删除；本地答案缓存也可在设置页一键清空。

### 6. 儿童隐私
本扩展不面向 13 岁以下儿童，也不会有意收集儿童个人信息。

### 7. 更新与联系
本政策如有变更，将在本仓库更新。如有疑问或数据相关请求，请通过 GitHub Issues 联系：
<https://github.com/YearEnd1/XueXiTong-Ai-Assistant/issues>

---

## English

### 1. Who we are and what the extension does
This is a study-assistance browser extension. On Chaoxing (超星/学习通) answer pages it extracts questions and asks **the large-language-model API that you configure yourself** for suggested answers, which you can preview, edit and choose whether to fill in. The extension operates no servers of its own.

### 2. How data is handled
- **Page content**: To recognise questions and show answers, the extension reads question text, options and text-entry fields on the current answer page, plus the URLs of question images only if you enable “Vision model” in settings. This content is assembled into requests sent **only to the model API endpoint you configured** (for example DeepSeek, OpenAI, Anthropic, Qwen or your own gateway). How that provider handles the content is governed by its own privacy policy; the developer does not receive or store it.
- **Settings and keys**: API base URL, API key, model, prompts, switches and blocked sites are kept in your browser's local storage (`chrome.storage.local`) and are never sent to the developer.
- **Answer cache**: Generated answers may be cached locally in `chrome.storage.local` to speed up repeated questions; you can clear it at any time in the extension settings.
- **Clipboard**: The extension writes answer text to the clipboard only when you click “复制 / Copy” or “复制全部 / Copy all”. It never reads clipboard contents.
- **Auto Watch (v1.5.0, off by default)**: When enabled, the extension reads task markers, visible `<video>` elements and document page-turn buttons locally on the course page. Its progress/status lives in memory / `chrome.storage.local` and is relayed between the top frame and task iframes only through extension-internal messages in the current tab. No viewing records are sent to the developer or any external server, and no remote script is injected or fetched.
- **No tracking**: There is no analytics, telemetry, advertising or tracking code, and no personal data is sold or shared by the developer.

### 3. Permissions
- `storage`: store the settings and cache described above locally.
- `tabs`: read the current tab's information so the popup can show answer status, send commands to answer pages and set the toolbar badge.
- Host permissions (requested on demand): access only the model API origin you enter in settings, to send answer and model-discovery requests.
- Content scripts (only on matching `chaoxing.com`, `chaoxing.cn`, `xueyinonline.com`, `edu.cn` pages): detect answer pages and display the floating panel.
- Web-accessible resources (`src/content/paste-main.js`, icons): allow the panel icon to load and lift paste restrictions on answer pages.

### 4. Third-party services
The extension calls the third-party model API you configure. Your use of those services is subject to their own terms and privacy policies. Do not send sensitive personal information to untrusted endpoints.

### 5. Retention and deletion
All local data lives in your browser. Uninstalling the extension or clearing its extension data removes everything; the local answer cache can also be cleared in settings.

### 6. Children's privacy
The extension is not directed to children under 13 and does not knowingly collect their personal information.

### 7. Changes and contact
Changes to this policy will be posted in this repository. For questions or data requests, contact us via GitHub Issues:
<https://github.com/YearEnd1/XueXiTong-Ai-Assistant/issues>
