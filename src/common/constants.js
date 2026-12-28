/* 学习通AI助手  全局常量/默认配置/提示词
 * 该文件被内容脚本(经典脚本按序注入)与后台 Service Worker(ESM 副作用导入)共同使用，
 * 统一挂在 globalThis.CQ 上，两种环境均可读取。 */
(function (root) {
  'use strict';
  const CQ = (root.CQ = root.CQ || {});
  if (CQ.__constantsLoaded) return;
  CQ.__constantsLoaded = true;

  CQ.VERSION = '1.5.0';
  CQ.NS = 'cq-ai-answer';

  CQ.MSG = {
    GET_CONFIG: 'cq:get-config',
    SAVE_CONFIG: 'cq:save-config',
    ANSWER: 'cq:answer',
    REPORT: 'cq:report',
    TAB_STATUS: 'cq:tab-status',
    TEST_CONNECTION: 'cq:test-connection',
    PROBE_MODELS: 'cq:probe-models',
    CACHE_GET: 'cq:cache-get',
    CACHE_SET: 'cq:cache-set',
    CACHE_CLEAR: 'cq:cache-clear',
    OPEN_OPTIONS: 'cq:open-options',
    PANEL_DECIDE: 'cq:panel-decide',
    PAGE_CMD: 'cq:page-cmd',
    TOAST: 'cq:toast',
    AGG_SNAPSHOT: 'cq:agg-snapshot',
    AGG_APPLY: 'cq:agg-apply',
    AGG_CLEAR: 'cq:agg-clear',
    AGG_SUBMIT: 'cq:agg-submit',
    AUTO_STATUS: 'cq:auto-status',
    AUTO_DECIDE: 'cq:auto-decide',
    AUTO_SCAN: 'cq:auto-scan',
    AUTO_START: 'cq:auto-start',
    AUTO_STOP: 'cq:auto-stop',
    AUTO_PROGRESS: 'cq:auto-progress',
    AUTO_TASK: 'cq:auto-task',
    AUTO_EVENT: 'cq:auto-event',
    AUTO_MEDIA: 'cq:auto-media',
    AUTO_INTENT_SET: 'cq:auto-intent-set',
    AUTO_INTENT_GET: 'cq:auto-intent-get'
  };

  /* 学习通答题页 URL 特征（用于识别指定答题网页） */
  CQ.URL_RULES = [
    { id: 'work',   page: '作业',     re: /\/work\/doHomeWorkNew/i },
    { id: 'work2',  page: '作业',     re: /\/mooc2\/work\/dowork/i },
    { id: 'preview',page: '作业预览', re: /\/work\/(doHomeWorkPreview|selectWorkQuestionYiPiYue|viewWork)/i },
    { id: 'exam',   page: '考试',     re: /\/exam(-ans)?\/test\/(reVersionTestStartNew|startNew|doExam|examTest)/i },
    { id: 'exam2',  page: '考试',     re: /\/(exam-ans|exam)\/exam\/test/i },
    { id: 'quiz',   page: '章节测验', re: /\/mooc-ans\/quiz\//i },
    { id: 'work3',  page: '作业',     re: /\/api\/work\//i },
    { id: 'exam3',  page: '考试',     re: /\/(exam-ans|exam)\/exam\//i },
    { id: 'quiz2',  page: '测验',     re: /\/quiz\//i },
    { id: 'work4',  page: '作业',     re: /\/mooc-ans\/work\//i },
    { id: 'param',  page: '答题',     re: /[?&](workId|examId|paperId|quizId)=/i }
  ];

  CQ.HOST_RE = /(^|\.)(chaoxing\.(com|cn)|xueyinonline\.(com|cn)|edu\.cn)$/i;

  /* 题目容器候选选择器（按优先级） */
  CQ.CONTAINER_SELECTORS = [
    '.TiMu', '.questionLi', 'div[class*="questionLi"]', 'div[class*="TiMu"]',
    '.Zy_TItle', '.queBox', '.Question', '.question-item', '.questionContent',
    '.queContent', '.examQue', '.questionDetail',
    '.ans-cc .subject', '.subject', '[data-questionid]', 'div[id^="question"]',
    'div[id^="ques"]', '.singleQuesId'
  ];
  /* 强特征容器：学习通题目专属 class/属性，题目校验时可直接采信（用于过滤视频课等页面的误报） */
  CQ.STRONG_CONTAINER_SELECTORS = [
    '.TiMu', '.questionLi', 'div[class*="questionLi"]', 'div[class*="TiMu"]',
    '.Zy_TItle', '.queBox', '.singleQuesId', '[data-questionid]'
  ];

  /* 模型预设：设置页模型选择下拉使用；vision 表示该模型支持图像输入 */
  CQ.MODEL_PRESETS = [
    { name: 'deepseek-chat',         label: 'DeepSeek V3（deepseek-chat）',         provider: 'openai',    baseUrl: 'https://api.deepseek.com/v1', vision: false },
    { name: 'deepseek-reasoner',     label: 'DeepSeek R1（deepseek-reasoner）',     provider: 'openai',    baseUrl: 'https://api.deepseek.com/v1', vision: false },
    { name: 'deepseek-flash',        label: 'DeepSeek Flash（deepseek-flash）',       provider: 'openai', baseUrl: 'https://api.deepseek.com/v1', vision: false },
    { name: 'deepseek-v4-pro',       label: 'DeepSeek V4 Pro（deepseek-v4-pro）',       provider: 'openai', baseUrl: 'https://api.deepseek.com/v1', vision: false },
    { name: 'gpt-4o-mini',           label: 'OpenAI GPT-4o mini（视觉）',           provider: 'openai',    baseUrl: 'https://api.openai.com/v1', vision: true },
    { name: 'gpt-4o',                label: 'OpenAI GPT-4o（视觉）',                provider: 'openai',    baseUrl: 'https://api.openai.com/v1', vision: true },
    { name: 'glm-4-flash',           label: '智谱 GLM-4-Flash',                     provider: 'openai',    baseUrl: 'https://open.bigmodel.cn/api/paas/v4', vision: false },
    { name: 'glm-4v-flash',          label: '智谱 GLM-4V-Flash（视觉）',            provider: 'openai',    baseUrl: 'https://open.bigmodel.cn/api/paas/v4', vision: true },
    { name: 'qwen-plus',             label: '通义千问 Qwen-Plus',                   provider: 'openai',    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', vision: false },
    { name: 'qwen-vl-plus',          label: '通义千问 Qwen-VL-Plus（视觉）',        provider: 'openai',    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', vision: true },
    { name: 'qwen-max',          label: '通义千问 Qwen-Max（旗舰）',          provider: 'openai', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', vision: false },
    { name: 'qwen-flash',        label: '通义千问 Qwen-Flash（高速低价）',     provider: 'openai', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', vision: false },
    { name: 'qwen-turbo',        label: '通义千问 Qwen-Turbo（均衡）',         provider: 'openai', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', vision: false },
    { name: 'qwen3.5-plus',      label: '通义千问 Qwen3.5-Plus（1M 上下文）',  provider: 'openai', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', vision: false },
    { name: 'qwen3.5-flash',     label: '通义千问 Qwen3.5-Flash',              provider: 'openai', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', vision: false },
    { name: 'qwen3-vl-plus',     label: '通义千问 Qwen3-VL-Plus（视觉）',      provider: 'openai', baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1', vision: true },
    { name: 'moonshot-v1-8k',        label: 'Kimi（moonshot-v1-8k）',               provider: 'openai',    baseUrl: 'https://api.moonshot.cn/v1', vision: false },
    { name: 'claude-3-5-sonnet-latest', label: 'Anthropic Claude 3.5 Sonnet（视觉）', provider: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', vision: true },
    { name: 'gpt-6.1-sol',        label: 'OpenAI GPT-6.1 Sol（视觉）',         provider: 'openai',    baseUrl: 'https://api.openai.com/v1', vision: true },
    { name: 'gpt-6-astra',        label: 'OpenAI GPT-6 Astra（视觉旗舰）',    provider: 'openai',    baseUrl: 'https://api.openai.com/v1', vision: true },
    { name: 'gpt-6-luna',         label: 'OpenAI GPT-6 Luna（视觉高性价比）', provider: 'openai',    baseUrl: 'https://api.openai.com/v1', vision: true },
    { name: 'gemini-3.1-pro-preview', label: 'Google Gemini 3.1 Pro Preview（视觉）', provider: 'openai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/', vision: true },
    { name: 'claude-opus-4-7',    label: 'Anthropic Claude Opus 4.7（视觉）',  provider: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', vision: true },
    { name: 'claude-sonnet-4-6',  label: 'Anthropic Claude Sonnet 4.6（视觉）', provider: 'anthropic', baseUrl: 'https://api.anthropic.com/v1', vision: true },
    { name: 'grok-4.7',           label: 'xAI Grok 4.7',                       provider: 'openai',    baseUrl: 'https://api.x.ai/v1', vision: false },
    { name: 'zen-big-pickle',                  label: '免密网关 Zen  Big Pickle',                     provider: 'zen', baseUrl: 'https://opencode.ai/zen/v1', vision: false },
    { name: 'zen-ling-3.1-flash-free',         label: '免密网关 Zen  Ling 3.1 Flash Free',            provider: 'zen', baseUrl: 'https://opencode.ai/zen/v1', vision: false },
    { name: 'zen-mimo-v2.6-flash-free',        label: '免密网关 Zen  MiMo V2.6 Flash Free',           provider: 'zen', baseUrl: 'https://opencode.ai/zen/v1', vision: false },
    { name: 'zen-nemotron-3.5-lightning-free', label: '免密网关 Zen  Nemotron 3.5 Lightning Free',    provider: 'zen', baseUrl: 'https://opencode.ai/zen/v1', vision: false },
    { name: 'zen-jev-1.13-free',               label: '免密网关 Zen  Jev 1.13 Free',                  provider: 'zen', baseUrl: 'https://opencode.ai/zen/v1', vision: false },
    { name: 'zen-step-5-preview-free',         label: '免密网关 Zen  Step 5 Preview Free',            provider: 'zen', baseUrl: 'https://opencode.ai/zen/v1', vision: false },
    { name: 'zen-longcat-2.5-preview-free',    label: '免密网关 Zen  LongCat 2.5 Preview Free',       provider: 'zen', baseUrl: 'https://opencode.ai/zen/v1', vision: false },
    { name: 'zen-space-bunny-free',            label: '免密网关 Zen  Space Bunny Free',               provider: 'zen', baseUrl: 'https://opencode.ai/zen/v1', vision: false },
    { name: 'kilo-auto-free',          label: '免密网关 Kilo  自动路由',           provider: 'kilo', baseUrl: 'https://api.kilo.ai/api/gateway', vision: false },
    { name: 'wb-cn-deepseek-v4.1-flash', label: 'WorkBuddy 国内版  DeepSeek V4.1 Flash（需令牌）', provider: 'workbuddy', baseUrl: 'https://copilot.tencent.com', vision: false },
    { name: 'wb-cn-deepseek-v4-pro',     label: 'WorkBuddy 国内版  DeepSeek V4 Pro（需令牌）',     provider: 'workbuddy', baseUrl: 'https://copilot.tencent.com', vision: false },
    { name: 'wb-cn-glm-5.3',             label: 'WorkBuddy 国内版  GLM 5.3（需令牌）',             provider: 'workbuddy', baseUrl: 'https://copilot.tencent.com', vision: false },
    { name: 'wb-cn-kimi-k3',             label: 'WorkBuddy 国内版  Kimi K3（需令牌）',             provider: 'workbuddy', baseUrl: 'https://copilot.tencent.com', vision: false },
    { name: 'wb-cn-minimax-m3',          label: 'WorkBuddy 国内版  MiniMax M3（需令牌）',          provider: 'workbuddy', baseUrl: 'https://copilot.tencent.com', vision: false },
    { name: 'wb-global-kimi-k3',         label: 'WorkBuddy AI 国际版  Kimi K3（需令牌实验）',     provider: 'workbuddy', baseUrl: 'https://www.workbuddy.ai', vision: false },
  ];

  CQ.TYPE_LABELS = {
    single: '单选题', multiple: '多选题', judge: '判断题',
    fill: '填空题', short: '简答题', unknown: '未知题型'
  };

  /* 悬浮窗配色（设置页「悬浮窗配色」可切换；--xxx 对应 panel.js 的 CSS 变量）。
   * sage 为默认松柏配色；其余主题在 sage 基础上覆盖，保证每套主题都拥有完整的颜色变量。 */
  const CQ_SAGE_THEME = {
    main: '#F4F5F0', secondary: '#E5ECE6', 'secondary-deep': '#2B4D43', 'deep-hover': '#234139',
    accent: '#B65A36', 'accent-hover': '#A44C2C', 'accent-ink': '#884429', ink: '#26352F',
    muted: '#76837C', line: '#DCE5DE', 'card-border': '#C9D6CE',
    'card-shadow': '0 12px 32px rgba(28,51,43,.16), 0 2px 6px rgba(28,51,43,.08)',
    scroll: '#BFCBC3', 'head-fg': '#F5F9F6',
    'status-fg': '#4C6056', 'status-dot': '#A4B1A9', 'status-ring': 'rgba(164,177,169,.16)',
    'ok-fg': '#2D6654', 'ok-dot': '#4C8C79', 'ok-ring': 'rgba(76,140,121,.14)',
    'accent-ring': 'rgba(182,90,54,.13)', 'err-fg': '#A14237', 'err-dot': '#B55445', 'err-ring': 'rgba(181,84,69,.13)',
    'pill-fg': '#EAF3EE', 'pill-bg': 'rgba(255,255,255,.10)', 'pill-border': 'rgba(255,255,255,.16)',
    'pill-ok-bg': '#DCEBE2', 'pill-ok-fg': '#245346', 'pill-busy-bg': '#F4DCCB', 'pill-busy-fg': '#7A3B21',
    'pill-err-bg': '#F2D4CE', 'pill-err-fg': '#7D2C25',
    'label-fg': '#55655D', 'switch-off': '#C4CFC8', 'knob-bg': '#FFFFFF', 'knob-shadow': 'rgba(20,40,32,.22)',
    'tabs-border': '#D8E2DB', 'tab-fg': '#68766F', 'tab-hover-fg': '#35473F', 'tab-hover-bg': 'rgba(255,255,255,.45)',
    'active-tab-bg': '#FFFFFF', 'shadow-sm': '0 1px 2px rgba(28,51,43,.08)',
    'pane-icon-bg': '#E3ECE5', 'pane-icon-fg': '#31594E', 'pane-title': '#22352C',
    'autotext-bg': '#FFFFFF', 'autotext-fg': '#4D5D55', 'autotext-border': '#DCE6DF', 'watch-note': '#6B7B73',
    surface: '#FFFFFF', 'surface-soft': '#FBFCFA', 'resbar-bg': '#EEF2ED', 'resbar-fg': '#68766F',
    'mini-bg': '#FFFFFF', 'mini-fg': '#52635B', 'mini-border': '#D2DDD5',
    'mini-hover-bg': '#F1F6F1', 'mini-hover-fg': '#2B5448', 'mini-hover-border': '#B5C9BD',
    'row-border': '#EEF2EE', 'type-bg': '#E8EFE9', 'type-fg': '#3C5D52', 'ans-fg': '#22332B',
    'conf-fg': '#8A9690', 'why-fg': '#65736B', 'hint-fg': '#9C4D2D',
    'retry-border': '#E3BFAE', 'retry-bg': '#FDF7F3', 'retry-hover-bg': '#FAEEE7',
    'pre-bg': '#FFFFFF', 'pre-fg': '#3B4D45',
    'row-ok': '#5B8C7B', 'row-skip': '#B8C3BC', 'row-skip-fg': '#8A9690', 'row-fail': '#B55445',
    'btn-bg': '#FFFFFF', 'btn-border': '#D4DED6', 'btn-fg': '#34483F', 'btn-hover-bg': '#EEF3EE',
    'btn-hover-border': '#B8CABF', 'on-accent': '#FFFFFF',
    'danger-fg': '#984730', 'danger-border': '#E3C5B8', 'danger-bg': '#FCF4EF',
    'danger-hover-bg': '#F9E9E0', 'danger-hover-border': '#D9AE9B',
    'on-bg': '#E1EDE5', 'on-border': '#A9C5B5', 'on-fg': '#255143',
    'foot-fg': '#7A867F', 'foot-border': '#E1E8E1', 'resize-hover-bg': 'rgba(182,90,54,.16)', grip: '#90A399'
  };
  const CQ_THEME = over => Object.assign({}, CQ_SAGE_THEME, over);
  CQ.PANEL_THEMES = [
    { id: 'sage', label: '松柏（默认）', colors: CQ_SAGE_THEME },
    {
      id: 'mono', label: '黑白灰', colors: CQ_THEME({
        main: '#F5F5F5', secondary: '#E7E7E7', 'secondary-deep': '#1E1E1E', 'deep-hover': '#000000',
        accent: '#2B2B2B', 'accent-hover': '#111111', 'accent-ink': '#1F1F1F', ink: '#1C1C1C',
        muted: '#6F6F6F', line: '#DCDCDC', 'card-border': '#C8C8C8',
        'card-shadow': '0 12px 32px rgba(0,0,0,.14), 0 2px 6px rgba(0,0,0,.06)',
        scroll: '#B8B8B8', 'head-fg': '#F7F7F7',
        'status-fg': '#4D4D4D', 'status-dot': '#A8A8A8', 'status-ring': 'rgba(0,0,0,.10)',
        'ok-fg': '#1F1F1F', 'ok-dot': '#4A4A4A', 'ok-ring': 'rgba(0,0,0,.12)',
        'accent-ring': 'rgba(43,43,43,.12)', 'err-fg': '#1A1A1A', 'err-dot': '#333333', 'err-ring': 'rgba(0,0,0,.14)',
        'pill-fg': '#EFEFEF', 'pill-bg': 'rgba(255,255,255,.10)', 'pill-border': 'rgba(255,255,255,.18)',
        'pill-ok-bg': '#E9E9E9', 'pill-ok-fg': '#1C1C1C', 'pill-busy-bg': '#CFCFCF', 'pill-busy-fg': '#1C1C1C',
        'pill-err-bg': '#BDBDBD', 'pill-err-fg': '#111111',
        'label-fg': '#555555', 'switch-off': '#BFBFBF', 'knob-bg': '#FFFFFF', 'knob-shadow': 'rgba(0,0,0,.25)',
        'tabs-border': '#D2D2D2', 'tab-fg': '#676767', 'tab-hover-fg': '#2C2C2C', 'tab-hover-bg': 'rgba(255,255,255,.55)',
        'active-tab-bg': '#FFFFFF', 'shadow-sm': '0 1px 2px rgba(0,0,0,.08)',
        'pane-icon-bg': '#EAEAEA', 'pane-icon-fg': '#2E2E2E', 'pane-title': '#1E1E1E',
        'autotext-bg': '#FFFFFF', 'autotext-fg': '#4A4A4A', 'autotext-border': '#DCDCDC', 'watch-note': '#666666',
        surface: '#FFFFFF', 'surface-soft': '#FAFAFA', 'resbar-bg': '#EFEFEF', 'resbar-fg': '#5E5E5E',
        'mini-bg': '#FFFFFF', 'mini-fg': '#505050', 'mini-border': '#D0D0D0',
        'mini-hover-bg': '#EFEFEF', 'mini-hover-fg': '#1F1F1F', 'mini-hover-border': '#A9A9A9',
        'row-border': '#EFEFEF', 'type-bg': '#EDEDED', 'type-fg': '#3F3F3F', 'ans-fg': '#1B1B1B',
        'conf-fg': '#8A8A8A', 'why-fg': '#616161', 'hint-fg': '#333333',
        'retry-border': '#BDBDBD', 'retry-bg': '#FAFAFA', 'retry-hover-bg': '#EFEFEF',
        'pre-bg': '#FFFFFF', 'pre-fg': '#3A3A3A',
        'row-ok': '#555555', 'row-skip': '#BDBDBD', 'row-skip-fg': '#8A8A8A', 'row-fail': '#2B2B2B',
        'btn-bg': '#FFFFFF', 'btn-border': '#D2D2D2', 'btn-fg': '#333333', 'btn-hover-bg': '#F0F0F0',
        'btn-hover-border': '#B0B0B0', 'on-accent': '#FFFFFF',
        'danger-fg': '#222222', 'danger-border': '#BDBDBD', 'danger-bg': '#F7F7F7',
        'danger-hover-bg': '#ECECEC', 'danger-hover-border': '#A5A5A5',
        'on-bg': '#E4E4E4', 'on-border': '#B0B0B0', 'on-fg': '#1F1F1F',
        'foot-fg': '#787878', 'foot-border': '#E0E0E0', 'resize-hover-bg': 'rgba(0,0,0,.12)', grip: '#9A9A9A'
      }) },
    {
      id: 'blue', label: '海盐蓝', colors: CQ_THEME({
        main: '#F2F6FB', secondary: '#E3ECF7', 'secondary-deep': '#1E3A5F', 'deep-hover': '#152C4A',
        accent: '#2563A8', 'accent-hover': '#1D4F8A', 'accent-ink': '#1B4D7C', ink: '#1D2F44',
        muted: '#6B7F95', line: '#D7E2EF', 'card-border': '#BED0E4',
        'card-shadow': '0 12px 32px rgba(22,45,74,.16), 0 2px 6px rgba(22,45,74,.08)',
        scroll: '#B4C5D8', 'head-fg': '#F4F8FD',
        'status-fg': '#486078', 'status-dot': '#A2B4C7', 'status-ring': 'rgba(162,180,199,.18)',
        'accent-ring': 'rgba(37,99,168,.14)',
        'pill-fg': '#EEF5FD', 'pill-busy-bg': '#D9E7F8', 'pill-busy-fg': '#1B4D7C',
        'label-fg': '#4D647C', 'switch-off': '#BCCADB', 'knob-shadow': 'rgba(22,48,80,.24)',
        'tabs-border': '#D3E0EF', 'tab-fg': '#5D738B', 'tab-hover-fg': '#263F5C', 'tab-hover-bg': 'rgba(255,255,255,.5)',
        'shadow-sm': '0 1px 2px rgba(22,45,74,.08)',
        'pane-icon-bg': '#E0EBF7', 'pane-icon-fg': '#29557F', 'pane-title': '#1A3048',
        'autotext-fg': '#43596F', 'autotext-border': '#D6E2EF', 'watch-note': '#657B91',
        'surface-soft': '#F9FBFE', 'resbar-bg': '#EBF1F8', 'resbar-fg': '#5F748B',
        'mini-fg': '#465F77', 'mini-border': '#CBD9E8', 'mini-hover-bg': '#EFF5FC',
        'mini-hover-fg': '#1E4E79', 'mini-hover-border': '#A6BFD8',
        'row-border': '#EDF2F8', 'type-bg': '#E3EDF8', 'type-fg': '#365B7D', 'ans-fg': '#172C43',
        'conf-fg': '#8496A8', 'why-fg': '#5C7085', 'hint-fg': '#9A5A16',
        'retry-border': '#B6D0E8', 'retry-bg': '#F4F9FE', 'retry-hover-bg': '#E6F1FB',
        'pre-fg': '#334C64', 'row-ok': '#4E8B7D', 'row-skip': '#B5C5D4', 'row-skip-fg': '#8496A8',
        'btn-border': '#CDDCEB', 'btn-fg': '#2C4560', 'btn-hover-bg': '#EEF5FB', 'btn-hover-border': '#A9C3DC',
        'on-bg': '#DDECF8', 'on-border': '#A3C3E0', 'on-fg': '#1F517C',
        'foot-fg': '#72879C', 'foot-border': '#DFE8F2', 'resize-hover-bg': 'rgba(37,99,168,.16)', grip: '#8FA5BC'
      }) },
    {
      id: 'violet', label: '薰衣草紫', colors: CQ_THEME({
        main: '#F7F4FB', secondary: '#EDE6F6', 'secondary-deep': '#4B3670', 'deep-hover': '#3A2A59',
        accent: '#7B4FB5', 'accent-hover': '#68409F', 'accent-ink': '#5E3693', ink: '#2E2341',
        muted: '#7D708F', line: '#E2D8EE', 'card-border': '#CDC0E2',
        'card-shadow': '0 12px 32px rgba(49,32,79,.16), 0 2px 6px rgba(49,32,79,.08)',
        scroll: '#BBAECC', 'head-fg': '#F8F4FD',
        'status-fg': '#594B6C', 'status-dot': '#B2A4C3', 'status-ring': 'rgba(178,164,195,.18)',
        'accent-ring': 'rgba(123,79,181,.14)',
        'pill-fg': '#F3EDFB', 'pill-busy-bg': '#E7DCF6', 'pill-busy-fg': '#4B2C73',
        'label-fg': '#5B4B70', 'switch-off': '#C4B7D4', 'knob-shadow': 'rgba(49,32,79,.22)',
        'tabs-border': '#DCCFEA', 'tab-fg': '#6B5D80', 'tab-hover-fg': '#37274E', 'tab-hover-bg': 'rgba(255,255,255,.5)',
        'shadow-sm': '0 1px 2px rgba(49,32,79,.08)',
        'pane-icon-bg': '#ECE4F6', 'pane-icon-fg': '#5C3C87', 'pane-title': '#2D2043',
        'autotext-fg': '#4D4160', 'autotext-border': '#E3D8EF', 'watch-note': '#706283',
        'surface-soft': '#FCFAFE', 'resbar-bg': '#F1ECF8', 'resbar-fg': '#6B5D80',
        'mini-fg': '#544669', 'mini-border': '#D8CCE8', 'mini-hover-bg': '#F5F0FA',
        'mini-hover-fg': '#543285', 'mini-hover-border': '#BFAAD8',
        'row-border': '#F0EAF6', 'type-bg': '#EDE6F7', 'type-fg': '#5A4376', 'ans-fg': '#251A36',
        'conf-fg': '#8A7D9C', 'why-fg': '#645777',
        'retry-border': '#D8BFE8', 'retry-bg': '#FAF5FD', 'retry-hover-bg': '#F2E8FA',
        'pre-fg': '#3E3250', 'row-skip': '#C6B9D5', 'row-skip-fg': '#8A7D9C',
        'btn-border': '#D7CCE6', 'btn-fg': '#392A4F', 'btn-hover-bg': '#F4EFFA', 'btn-hover-border': '#BEADD3',
        'on-bg': '#E9DFF5', 'on-border': '#B8A3D4', 'on-fg': '#4C2C7A',
        'foot-fg': '#796C8D', 'foot-border': '#E8DFF1', 'resize-hover-bg': 'rgba(123,79,181,.16)', grip: '#9A8BAF'
      }) },
    {
      id: 'pink', label: '樱花粉', colors: CQ_THEME({
        main: '#FDF5F6', secondary: '#F9E4E8', 'secondary-deep': '#7A3B4E', 'deep-hover': '#632E3F',
        accent: '#C45878', 'accent-hover': '#AA4563', 'accent-ink': '#8E3B55', ink: '#3B2630',
        muted: '#8A727B', line: '#F0DCE2', 'card-border': '#E6C8D1',
        'card-shadow': '0 12px 32px rgba(78,39,50,.16), 0 2px 6px rgba(78,39,50,.08)',
        scroll: '#D3BAC3', 'head-fg': '#FFF6F8',
        'status-fg': '#6B4E59', 'status-dot': '#C4AAB3', 'status-ring': 'rgba(196,170,179,.22)',
        'accent-ring': 'rgba(196,88,120,.15)',
        'pill-fg': '#FFF0F4', 'pill-busy-bg': '#FBE0E7', 'pill-busy-fg': '#8E3B55',
        'label-fg': '#654A55', 'switch-off': '#E0C6CE', 'knob-shadow': 'rgba(78,39,50,.24)',
        'tabs-border': '#EBD3DB', 'tab-fg': '#846B75', 'tab-hover-fg': '#4A2D38', 'tab-hover-bg': 'rgba(255,255,255,.55)',
        'shadow-sm': '0 1px 2px rgba(78,39,50,.08)',
        'pane-icon-bg': '#F8E3E9', 'pane-icon-fg': '#8C425C', 'pane-title': '#3A202C',
        'autotext-fg': '#5B434D', 'autotext-border': '#F0DBE2', 'watch-note': '#7C6570',
        'surface-soft': '#FFF9FA', 'resbar-bg': '#FBEEF1', 'resbar-fg': '#806770',
        'mini-fg': '#5F4650', 'mini-border': '#E6D0D8', 'mini-hover-bg': '#FCF1F4',
        'mini-hover-fg': '#8C3B56', 'mini-hover-border': '#D6B3BF',
        'row-border': '#F8ECEF', 'type-bg': '#F8E6EB', 'type-fg': '#7D4658', 'ans-fg': '#34202A',
        'conf-fg': '#9B838C', 'why-fg': '#6F5761',
        'retry-border': '#E6B9C9', 'retry-bg': '#FFF5F8', 'retry-hover-bg': '#FCE8EE',
        'pre-fg': '#4B3440', 'row-skip': '#D1BAC2', 'row-skip-fg': '#9B838C',
        'btn-border': '#E0C9D1', 'btn-fg': '#4B303B', 'btn-hover-bg': '#FCEFF2', 'btn-hover-border': '#D2ADB9',
        'on-bg': '#F7DFE8', 'on-border': '#D9AFC0', 'on-fg': '#843850',
        'foot-fg': '#876E78', 'foot-border': '#F2E2E7', 'resize-hover-bg': 'rgba(196,88,120,.16)', grip: '#B399A3'
      }) },
    {
      id: 'amber', label: '琥珀金', colors: CQ_THEME({
        main: '#FAF6EF', secondary: '#F3E9D8', 'secondary-deep': '#4D3B26', 'deep-hover': '#3A2C1B',
        accent: '#B7791F', 'accent-hover': '#9A6414', 'accent-ink': '#7A4B12', ink: '#33291D',
        muted: '#857765', line: '#EADDC8', 'card-border': '#D9C6AA',
        'card-shadow': '0 12px 32px rgba(61,45,25,.16), 0 2px 6px rgba(61,45,25,.08)',
        scroll: '#CBBBA0', 'head-fg': '#FFF9F0',
        'status-fg': '#655442', 'status-dot': '#BAAAA0', 'status-ring': 'rgba(186,170,160,.2)',
        'accent-ring': 'rgba(183,121,31,.16)',
        'pill-fg': '#FFF4E4', 'pill-busy-bg': '#F5E1BC', 'pill-busy-fg': '#6E4610',
        'label-fg': '#5E4E3C', 'switch-off': '#D1C2AD', 'knob-shadow': 'rgba(61,45,25,.24)',
        'tabs-border': '#E5D5BE', 'tab-fg': '#7A6A56', 'tab-hover-fg': '#4A3923', 'tab-hover-bg': 'rgba(255,255,255,.5)',
        'shadow-sm': '0 1px 2px rgba(61,45,25,.08)',
        'pane-icon-bg': '#F3E7D2', 'pane-icon-fg': '#77551F', 'pane-title': '#382B1A',
        'autotext-fg': '#59493A', 'autotext-border': '#EADBC4', 'watch-note': '#7D6D59',
        'surface-soft': '#FEFAF3', 'resbar-bg': '#F4EBDD', 'resbar-fg': '#76644F',
        'mini-fg': '#5E4C37', 'mini-border': '#E1D0B7', 'mini-hover-bg': '#F8F0E3',
        'mini-hover-fg': '#6B4A16', 'mini-hover-border': '#CDB592',
        'row-border': '#F4EBDD', 'type-bg': '#F5EAD5', 'type-fg': '#715634', 'ans-fg': '#2E2417',
        'conf-fg': '#978875', 'why-fg': '#6D5D4A',
        'retry-border': '#E3C08F', 'retry-bg': '#FDF6EA', 'retry-hover-bg': '#F8ECD8',
        'pre-fg': '#453727', 'row-skip': '#C9BCA7', 'row-skip-fg': '#978875',
        'btn-border': '#E0D0B9', 'btn-fg': '#453523', 'btn-hover-bg': '#F7EFE1', 'btn-hover-border': '#C6AE8C',
        'on-bg': '#F3E4C8', 'on-border': '#CDB182', 'on-fg': '#654514',
        'foot-fg': '#827362', 'foot-border': '#EBDFC9', 'resize-hover-bg': 'rgba(183,121,31,.18)', grip: '#AC9C86'
      }) },
    {
      id: 'night', label: '夜墨黑（深色）', colors: CQ_THEME({
        main: '#15181D', secondary: '#242B36', 'secondary-deep': '#0B0E13', 'deep-hover': '#1A222D',
        accent: '#2E74C4', 'accent-hover': '#3A80CE', 'accent-ink': '#8FC7FF', ink: '#E6EDF5',
        muted: '#94A3B5', line: '#2E3846', 'card-border': '#394659',
        'card-shadow': '0 12px 32px rgba(0,0,0,.45), 0 2px 6px rgba(0,0,0,.30)',
        scroll: '#4D5C70', 'head-fg': '#F1F5FB',
        'status-fg': '#A7B6C8', 'status-dot': '#64748B', 'status-ring': 'rgba(100,116,139,.26)',
        'ok-fg': '#7ADBB8', 'ok-dot': '#45B693', 'ok-ring': 'rgba(69,182,147,.22)',
        'accent-ring': 'rgba(79,155,255,.22)', 'err-fg': '#FF9B91', 'err-dot': '#E8736A', 'err-ring': 'rgba(232,115,106,.22)',
        'pill-fg': '#DCE7F5', 'pill-bg': 'rgba(255,255,255,.08)', 'pill-border': 'rgba(255,255,255,.16)',
        'pill-ok-bg': '#193F35', 'pill-ok-fg': '#8CE2C2', 'pill-busy-bg': '#1D3650', 'pill-busy-fg': '#A9D2FF',
        'pill-err-bg': '#4A2422', 'pill-err-fg': '#FFB4AC',
        'label-fg': '#B7C4D3', 'switch-off': '#3D4A5C', 'knob-bg': '#F5F9FF', 'knob-shadow': 'rgba(0,0,0,.45)',
        'tabs-border': '#344253', 'tab-fg': '#A5B4C6', 'tab-hover-fg': '#E9F1FB', 'tab-hover-bg': 'rgba(255,255,255,.06)',
        'active-tab-bg': '#2C3A4D', 'shadow-sm': '0 1px 2px rgba(0,0,0,.30)',
        'pane-icon-bg': '#1E3047', 'pane-icon-fg': '#8CC1FF', 'pane-title': '#E6EDF5',
        'autotext-bg': '#17202B', 'autotext-fg': '#C7D5E4', 'autotext-border': '#2E4054', 'watch-note': '#8FA5BC',
        surface: '#1C2430', 'surface-soft': '#121821', 'resbar-bg': '#232E3C', 'resbar-fg': '#9FB2C7',
        'mini-bg': '#243140', 'mini-fg': '#B8C8DA', 'mini-border': '#3A4C61',
        'mini-hover-bg': '#2E4157', 'mini-hover-fg': '#EAF2FD', 'mini-hover-border': '#55708C',
        'row-border': '#293443', 'type-bg': '#243348', 'type-fg': '#A6C8F5', 'ans-fg': '#F1F6FC',
        'conf-fg': '#8B9EB5', 'why-fg': '#A6B6C9', 'hint-fg': '#FFB08C',
        'retry-border': '#365B84', 'retry-bg': '#1B2E44', 'retry-hover-bg': '#243B55',
        'pre-bg': '#1A2330', 'pre-fg': '#D3E0EE',
        'row-ok': '#57B89A', 'row-skip': '#56667A', 'row-skip-fg': '#8396AB', 'row-fail': '#E5786C',
        'btn-bg': '#222D3B', 'btn-border': '#344557', 'btn-fg': '#DCE8F4', 'btn-hover-bg': '#2A3849',
        'btn-hover-border': '#4A607A', 'on-accent': '#FFFFFF',
        'danger-fg': '#FFA995', 'danger-border': '#68413E', 'danger-bg': '#2E2024',
        'danger-hover-bg': '#3D292D', 'danger-hover-border': '#8A5550',
        'on-bg': '#1B354F', 'on-border': '#3C6A9A', 'on-fg': '#A9D4FF',
        'foot-fg': '#93A5B9', 'foot-border': '#2D3948', 'resize-hover-bg': 'rgba(105,170,255,.24)', grip: '#5E738B'
      }) }
  ];
  CQ.PANEL_THEME_IDS = CQ.PANEL_THEMES.map(t => t.id);

  CQ.DEFAULT_CONFIG = {
    provider: 'openai',                       // openai | anthropic | zen | kilo | workbuddy
    baseUrl: 'https://api.deepseek.com/v1',   // OpenAI 兼容端点（结尾可带 /v1）
    apiKey: '',
    model: 'deepseek-chat',
    temperature: 0.2,
    maxTokens: 4096,
    timeoutMs: 60000,
    extraHeaders: '',                          // 每行一个 "Header: value"
    systemPrompt: '',                          // 留空使用内置提示词
    batchSize: 5,                              // 每轮请求发送的题目数
    requestDelayMs: 800,                       // 两轮请求之间的间隔
    masterEnabled: true,                       // 总开关：关闭后 AI 答题/回填/交卷全部暂停（默认开）
    autoDetect: true,                          // 自动识别答题页
    autoAnswer: false,                         // 识别后立即开始 AI 答题
    previewFirst: true,                        // 先预览结果，手动点应用才填
    autoSubmit: false,                         // 填完后自动交卷（危险，默认关）
    autoNext: false,                            // 交卷后自动跳转下一章节答题页（默认关）
    minConfidence: 0.0,                        // 低于此置信度的题不填写
    enableCache: true,                         // 题目-答案本地缓存
    includeImages: false,                      // 将题干图片发给支持视觉的模型
    verifyAnswers: false,                       // 答案检测：首次回答后独立核验，不一致的题单独重答（API 用量增加）
    smartShow: true,                           // 智能显示：仅学习通域名或识别到题目的页面自动弹出悬浮窗（其它网站不弹）
    blockedSites: [],                          // 已屏蔽悬浮窗的网站（站点主机名，去 www.，同时覆盖其子域名）
    blockHint: true,                           // 屏蔽站点后显示可撤销提示条
    modelList: [],                             // 最近一次「探测模型」得到的模型 id 列表（供下拉框选择）
    unlockPaste: true,                         // 自动解锁网页对粘贴的限制（输入框 / 富文本 / UEditor iframe 可正常粘贴）
    autoWatch: false,                          // 自动看课：自动完成视频与文档/PPT 任务点（默认关）
    autoWatchSpeed: 2,                         // 自动看课视频倍速（1 / 1.25 / 1.5 / 2）
    autoWatchDoc: true,                        // 自动看课包含文档/PPT 翻页阅读
    autoWatchNext: false,                      // 自动看课全部完成后尝试进入下一节（默认关，稳妥）
    autoWatchIdleMs: 20000,                    // 文档/视频等待加载的兜底超时（10~60 秒，过短会误判未完成）
    uiCollapsed: false,
    uiPos: null,
    uiSize: null,                              // 悬浮窗手动调整后的尺寸 {w,h}，null 表示使用默认紧凑尺寸
    panelTheme: 'sage'                         // 悬浮窗配色：sage/mono/blue/violet/pink/amber/night（见 CQ.PANEL_THEMES）
  };

  CQ.PROMPT = {
    system: [
      '你是一个严谨的在线课程答题助手，需要为给定的题目给出最可能的正确答案。',
      '严格遵守以下规则：',
      '1. 只输出一个 JSON 数组，不要输出 Markdown 代码块、前后缀解释或任何多余文字。',
      '2. 数组元素格式：{"index":题号,"answer":[...],"confidence":0到1的小数,"reason":"不超过40字的简短理由"}',
      '3. 单选题：answer 为选项字母数组，如 ["B"]。',
      '4. 多选题：answer 为所有正确选项字母，如 ["A","C"]。',
      '5. 判断题：answer 为 ["对"] 或 ["错"]。',
      '6. 填空题：answer 为按空位顺序的字符串数组，数量必须与题目 blanks 字段一致（blanks 是几就输出几个答案，每个空位一个元素），如 blanks=2 时输出 ["1954","巴黎"]；答案本身不要包含题号。',
      '7. 简答题/论述题：answer 为只含一个字符串的数组，写核心要点，用分号分隔，不超过200字。',
      '8. 题目里可能出现 HTML 标签或图片链接，仅作理解参考，不要复述题干。',
      '9. 若题干或某个选项包含图片，而本次请求附带了图片，请按随消息的「图片顺序说明」把图片对应到题干或具体选项后作答；选项字母始终以 options 里的 key 为准。',
      '10. 不确定时也要给出最可能的答案，但 confidence 要如实降低；完全不会时 answer 给空数组，confidence 给 0。'
    ].join('\n'),
    userPrefix: '请作答以下题目（共 {count} 题），严格按系统要求输出 JSON 数组：\n',
    retry: '你上一次的输出不是合法 JSON。请重新只输出 JSON 数组，不要包含任何其他字符。你上次的输出是：\n',
    retryBest: '注意：这是用户手动点击「重试」后的重新作答。以下题目此前因置信度不足未被填写。请重新独立作答，给出你认为最可能的答案；即使不确定，answer 也必须给出一个最佳答案（不要留空），confidence 如实填写。'
  };

  CQ.CACHE_KEY = 'cq-ai-answer:cache';
  CQ.CACHE_MAX = 2000;
})(typeof globalThis !== 'undefined' ? globalThis : self);
