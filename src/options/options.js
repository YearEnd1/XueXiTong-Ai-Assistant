/* 设置页：自动保存 + 连接测试 + 站点权限申请 + 模型探测 + 导入导出 */
const MSG = {
  GET_CONFIG: 'cq:get-config', SAVE_CONFIG: 'cq:save-config',
  TEST_CONNECTION: 'cq:test-connection', CACHE_CLEAR: 'cq:cache-clear',
  PROBE_MODELS: 'cq:probe-models'
};
const send = m => chrome.runtime.sendMessage(m);

const TEXT_FIELDS = ['provider', 'model', 'baseUrl', 'apiKey', 'extraHeaders', 'systemPrompt', 'panelTheme'];
const NUM_FIELDS = ['temperature', 'maxTokens', 'timeoutMs', 'batchSize', 'requestDelayMs', 'minConfidence', 'autoWatchSpeed'];
const BOOL_FIELDS = ['masterEnabled', 'autoDetect', 'autoAnswer', 'previewFirst', 'enableCache', 'verifyAnswers', 'includeImages', 'autoSubmit', 'autoNext', 'smartShow', 'blockHint', 'unlockPaste', 'autoWatch', 'autoWatchDoc', 'autoWatchNext'];

const PROVIDER_ORDER = ['openai', 'anthropic', 'zen', 'kilo', 'workbuddy'];
const PROVIDER_LABELS = {
  openai: 'OpenAI 兼容', anthropic: 'Claude（Anthropic）',
  zen: '免密网关 Zen', kilo: '免密网关 Kilo', workbuddy: 'WorkBuddy'
};
const PROVIDER_FALLBACK = {
  openai: { baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  anthropic: { baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-4-6' },
  zen: { baseUrl: 'https://opencode.ai/zen/v1', model: 'zen-big-pickle' },
  kilo: { baseUrl: 'https://api.kilo.ai/api/gateway', model: 'kilo-auto-free' },
  workbuddy: { baseUrl: 'https://copilot.tencent.com', model: 'wb-cn-deepseek-v4.1-flash' }
};

let cfg = null;
let blockedSites = [];
let probeBusy = false;

async function init() {
  document.getElementById('ver').textContent = chrome.runtime.getManifest().version || '1.0';
  const r = await send({ type: MSG.GET_CONFIG });
  cfg = r.config || {};
  blockedSites = Array.isArray(cfg.blockedSites) ? cfg.blockedSites.slice() : [];
  TEXT_FIELDS.forEach(f => { if (f !== 'model') document.getElementById(f).value = cfg[f] ?? ''; });
  NUM_FIELDS.forEach(f => { document.getElementById(f).value = cfg[f] ?? ''; });
  BOOL_FIELDS.forEach(f => { document.getElementById(f).checked = !!cfg[f]; });
  populateThemeOptions();
  populateModelOptions();
  updateVisionHint();
  renderBlockedSites();
  attach();
}

/* ---------- 悬浮窗配色：下拉框 + 实时预览 ---------- */
function panelThemeList() {
  const list = (globalThis.CQ && Array.isArray(CQ.PANEL_THEMES)) ? CQ.PANEL_THEMES : [];
  return list.length ? list : [{ id: 'sage', label: '松柏（默认）', colors: {} }];
}

function renderThemePreview(id) {
  const list = panelThemeList();
  const theme = list.find(t => t.id === id) || list[0];
  const preview = document.getElementById('themePreview');
  if (!preview) return;
  preview.dataset.theme = theme.id;
  const colors = theme.colors || {};
  Object.keys(colors).forEach(k => preview.style.setProperty('--' + k, colors[k]));
}

function populateThemeOptions() {
  const sel = document.getElementById('panelTheme');
  if (!sel) return;
  const list = panelThemeList();
  const cur = String((cfg && cfg.panelTheme) || 'sage');
  sel.innerHTML = '';
  list.forEach(theme => {
    const opt = document.createElement('option');
    opt.value = theme.id;
    opt.textContent = theme.label;
    sel.appendChild(opt);
  });
  sel.value = list.some(t => t.id === cur) ? cur : list[0].id;
  renderThemePreview(sel.value);
}

function collect() {
  const out = { ...cfg };
  TEXT_FIELDS.forEach(f => { out[f] = document.getElementById(f).value; });
  NUM_FIELDS.forEach(f => { out[f] = Number(document.getElementById(f).value); });
  BOOL_FIELDS.forEach(f => { out[f] = document.getElementById(f).checked; });
  out.blockedSites = blockedSites.slice();
  return out;
}

let saveTimer = null;
function autosave() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const r = await send({ type: MSG.SAVE_CONFIG, config: collect() });
    cfg = r.config || cfg;
    out('已自动保存', 'ok');
  }, 400);
}

/* ---------- 模型下拉框：探测到的模型 + 内置预设（不再手动输入） ---------- */
function populateModelOptions() {
  const sel = document.getElementById('model');
  if (!sel) return;
  const cur = String((cfg && cfg.model) || '').trim();
  const probed = Array.isArray(cfg && cfg.modelList) ? cfg.modelList : [];
  const presets = (globalThis.CQ && CQ.MODEL_PRESETS) || [];
  const provider = (cfg && cfg.provider) || 'openai';
  const seen = new Set();
  sel.innerHTML = '';
  const add = (group, value, text, dataset) => {
    if (seen.has(value)) return;
    seen.add(value);
    const opt = document.createElement('option');
    opt.value = value;
    opt.textContent = text;
    if (dataset) Object.keys(dataset).forEach(k => { if (dataset[k]) opt.dataset[k] = dataset[k]; });
    group.appendChild(opt);
  };

  if (probed.length) {
    const g = document.createElement('optgroup');
    g.label = '探测到的模型（' + probed.length + '）';
    probed.forEach(id => add(g, id, id, null));
    sel.appendChild(g);
  }
  // 当前协议的内置预设排在最前，其余协议分组列在后面（选中后自动切换协议与地址）
  const order = [provider].concat(PROVIDER_ORDER.filter(p => p !== provider));
  for (const pv of order) {
    const list = presets.filter(p => (p.provider || 'openai') === pv);
    if (!list.length) continue;
    const g = document.createElement('optgroup');
    g.label = (pv === provider ? '内置预设 · ' : '其它协议预设 · ') + (PROVIDER_LABELS[pv] || pv);
    list.forEach(p => add(g, p.name, p.label + (p.vision ? '  支持视觉' : ''), {
      provider: p.provider || '', baseUrl: p.baseUrl || '', vision: p.vision ? '1' : ''
    }));
    sel.appendChild(g);
  }
  if (cur && !seen.has(cur)) {
    const opt = document.createElement('option');
    opt.value = cur;
    opt.textContent = cur + '（当前配置）';
    opt.dataset.current = '1';
    sel.insertBefore(opt, sel.firstChild);
    seen.add(cur);
  }
  if (!sel.options.length) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = '请先点击「探测模型」';
    sel.appendChild(opt);
  }
  sel.value = cur && seen.has(cur) ? cur : (sel.options[0] ? sel.options[0].value : '');
}

function onModelChange() {
  const sel = document.getElementById('model');
  const opt = sel.selectedOptions[0];
  if (!sel.value || !opt) return;
  if (opt.dataset.provider) {
    document.getElementById('provider').value = opt.dataset.provider;
    if (opt.dataset.baseUrl) document.getElementById('baseUrl').value = opt.dataset.baseUrl;
    if (opt.dataset.provider === 'zen' || opt.dataset.provider === 'kilo') {
      document.getElementById('apiKey').value = '';
    }
  }
  updateVisionHint();
  autosave();
}

function onProviderChange() {
  const provider = document.getElementById('provider').value;
  const baseEl = document.getElementById('baseUrl');
  const modelSel = document.getElementById('model');
  const presets = (globalThis.CQ && CQ.MODEL_PRESETS) || [];
  const fb = PROVIDER_FALLBACK[provider] || PROVIDER_FALLBACK.openai;
  // 免密网关不需要（也不应收到）用户的 API Key
  if (provider === 'zen' || provider === 'kilo') document.getElementById('apiKey').value = '';
  // Base URL 为空或仍是已知服务/协议默认地址时，自动换成新协议的默认地址；自定义网关地址保留
  const knownBases = new Set(Object.values(PROVIDER_FALLBACK).map(x => String(x.baseUrl).replace(/\/+$/, '')));
  presets.forEach(p => { if (p.baseUrl) knownBases.add(String(p.baseUrl).replace(/\/+$/, '')); });
  const curBase = String(baseEl.value || '').trim().replace(/\/+$/, '');
  if (!curBase || knownBases.has(curBase)) baseEl.value = fb.baseUrl;
  // 当前模型不属于新协议的内置预设时，自动选中新协议的默认模型
  const curModel = String(modelSel.value || '').trim();
  const ownPresets = presets.filter(p => (p.provider || 'openai') === provider);
  if (!ownPresets.some(p => p.name === curModel)) {
    const def = ownPresets.find(p => p.name === fb.model) || ownPresets[0];
    if (def) modelSel.value = def.name;
  }
  cfg = { ...(cfg || {}), provider, baseUrl: baseEl.value, model: modelSel.value.trim() || (cfg && cfg.model) || '' };
  populateModelOptions();
  updateVisionHint();
  autosave();
}

function updateVisionHint() {
  const hint = document.getElementById('visionHint');
  if (!hint) return;
  if (!document.getElementById('includeImages').checked) { hint.textContent = ''; return; }
  const model = document.getElementById('model').value.trim();
  const p = ((globalThis.CQ && CQ.MODEL_PRESETS) || []).find(x => x.name === model);
  if (p && p.vision) hint.textContent = ' 当前预设模型支持视觉输入，题干图片会随题目一起发送。';
  else if (p) hint.textContent = ' 当前预设模型不支持视觉输入，建议换成标注「支持视觉」的模型（如 gpt-4o / qwen-vl-plus / glm-4v-flash）。';
  else hint.textContent = ' 已启用视觉模型：请确认所选模型支持图像输入（OpenAI 兼容接口需支持 image_url 内容）。';
}

function out(text, tone) {
  const el = document.getElementById('testOut');
  el.textContent = text;
  el.className = 'out' + (tone ? ' ' + tone : '');
}

function probeOut(text, tone) {
  const el = document.getElementById('probeOut');
  if (!el) return;
  el.textContent = text;
  el.className = 'out' + (tone ? ' ' + tone : '');
}

/* ---------- 已屏蔽网站列表 ---------- */
function renderBlockedSites() {
  const ul = document.getElementById('blockedList');
  const empty = document.getElementById('blockedEmpty');
  if (!ul || !empty) return;
  ul.innerHTML = '';
  const list = Array.isArray(blockedSites) ? blockedSites : [];
  empty.style.display = list.length ? 'none' : '';
  list.forEach(site => {
    const li = document.createElement('li');
    const code = document.createElement('code');
    code.textContent = site;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ghost';
    btn.textContent = '取消屏蔽';
    btn.addEventListener('click', () => unblockSite(site));
    li.appendChild(code);
    li.appendChild(btn);
    ul.appendChild(li);
  });
}

async function unblockSite(site) {
  try {
    const r = await send({ type: MSG.GET_CONFIG });
    const cur = (r && r.config) || {};
    const next = (cur.blockedSites || []).filter(s => s !== site);
    const saved = await send({ type: MSG.SAVE_CONFIG, config: { ...cur, blockedSites: next } });
    blockedSites = (saved && saved.config && saved.config.blockedSites) || next;
    if (cfg) cfg = { ...cfg, blockedSites };
    renderBlockedSites();
    out('已取消屏蔽：' + site, 'ok');
  } catch (e) {
    out('取消屏蔽失败：' + ((e && e.message) || e), 'err');
  }
}

/* ---------- 站点访问权限 ---------- */
function ensureHostPermission(baseUrl) {
  return new Promise(resolve => {
    let origin = null;
    try { origin = new URL(String(baseUrl || '')).origin; } catch (e) { /* ignore */ }
    if (!origin || !/^https?:/.test(origin)) {
      resolve({ ok: false, error: 'API 地址不是合法 URL：' + (baseUrl || '') });
      return;
    }
    const perm = { origins: [origin + '/*'] };
    try {
      chrome.permissions.contains(perm, has => {
        if (has) { resolve({ ok: true, origin }); return; }
        try {
          chrome.permissions.request(perm, granted => {
            resolve(granted ? { ok: true, origin } : { ok: false, origin, error: '未授予 ' + origin + ' 的访问权限' });
          });
        } catch (e) {
          resolve({ ok: false, origin, error: '申请权限失败：' + ((e && e.message) || e) });
        }
      });
    } catch (e) {
      resolve({ ok: false, origin, error: '检查权限失败：' + ((e && e.message) || e) });
    }
  });
}

function attach() {
  if (attach.done) return;
  attach.done = true;
  [...TEXT_FIELDS, ...NUM_FIELDS].forEach(f => {
    document.getElementById(f).addEventListener('input', autosave);
    document.getElementById(f).addEventListener('change', autosave);
  });
  BOOL_FIELDS.forEach(f => {
    document.getElementById(f).addEventListener('change', autosave);
  });

  document.getElementById('model').addEventListener('change', onModelChange);
  document.getElementById('provider').addEventListener('change', onProviderChange);
  document.getElementById('includeImages').addEventListener('change', updateVisionHint);
  const themeSel = document.getElementById('panelTheme');
  if (themeSel) themeSel.addEventListener('change', () => renderThemePreview(themeSel.value));

  // 其它标签页/悬浮窗改动了配置（例如屏蔽了某个网站、探测了模型）时同步刷新
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes.cqConfig) return;
      const nv = changes.cqConfig.newValue || {};
      const next = Array.isArray(nv.blockedSites) ? nv.blockedSites : [];
      if (JSON.stringify(next) !== JSON.stringify(blockedSites)) {
        blockedSites = next;
        if (cfg) cfg = { ...cfg, blockedSites: next };
        renderBlockedSites();
      }
      const themeIds = panelThemeList().map(t => t.id);
      const nextTheme = themeIds.includes(nv.panelTheme) ? nv.panelTheme : 'sage';
      const themeSel2 = document.getElementById('panelTheme');
      if (themeSel2 && themeSel2.value !== nextTheme) {
        themeSel2.value = nextTheme;
        renderThemePreview(nextTheme);
      }
      if (cfg && cfg.panelTheme !== nextTheme) cfg = { ...cfg, panelTheme: nextTheme };
    });
  } catch (e) { /* ignore */ }

  document.getElementById('probeModels').addEventListener('click', async () => {
    if (probeBusy) return;
    const c = collect();
    const freeLane = c.provider === 'zen' || c.provider === 'kilo';
    if (!c.apiKey && !freeLane && !/authorization/i.test(c.extraHeaders || '')) {
      probeOut('请先填写 API Key（或自定义 Authorization 头）', 'err');
      return;
    }
    probeBusy = true;
    probeOut('探测中…', '');
    try {
      const p = await ensureHostPermission(c.baseUrl);
      if (!p.ok) { probeOut(p.error || '未获得该域名的访问权限，无法探测模型', 'err'); return; }
      const r = await send({ type: MSG.PROBE_MODELS, config: c });
      if (!r || !r.ok) { probeOut('探测失败：' + ((r && r.error) || '未知错误'), 'err'); return; }
      const models = Array.isArray(r.models) ? r.models : [];
      if (!models.length) { probeOut('探测失败：接口没有返回可用模型', 'err'); return; }
      cfg = { ...(cfg || {}), modelList: models };
      if (!models.includes(cfg.model)) cfg.model = models[0];
      populateModelOptions();
      updateVisionHint();
      const saved = await send({ type: MSG.SAVE_CONFIG, config: collect() });
      cfg = saved.config || cfg;
      populateModelOptions();
      updateVisionHint();
      probeOut((r.note || ('探测到 ' + models.length + ' 个模型')) + '，已填入下拉框' +
        (r.free && r.free.length ? '（其中 ' + r.free.length + ' 个免费）' : ''), 'ok');
    } catch (e) {
      probeOut('探测失败：' + ((e && e.message) || e), 'err');
    } finally {
      probeBusy = false;
    }
  });

  document.getElementById('showKey').addEventListener('click', () => {
    const el = document.getElementById('apiKey');
    el.type = el.type === 'password' ? 'text' : 'password';
  });

  document.getElementById('test').addEventListener('click', async () => {
    const c = collect();
    const freeLane = c.provider === 'zen' || c.provider === 'kilo';
    if (!c.apiKey && !freeLane && !/authorization/i.test(c.extraHeaders || '')) {
      out('请先填写 API Key（或自定义 Authorization 头）', 'err');
      return;
    }
    out('连接测试中', '');
    const r = await send({ type: MSG.TEST_CONNECTION, config: c });
    out(r.ok ? `连接成功  示例答案：${r.sample || ''}${r.note ? '  ' + r.note : ''}` : `失败  ${r.error}`, r.ok ? 'ok' : 'err');
  });

  document.getElementById('grantHost').addEventListener('click', async () => {
    const c = collect();
    const p = await ensureHostPermission(c.baseUrl);
    out(p.ok ? '已授予 ' + p.origin + ' 的访问权限' : (p.error || '授权被拒绝或已授权'), p.ok ? 'ok' : 'err');
  });

  document.getElementById('clearCache').addEventListener('click', async () => {
    await send({ type: MSG.CACHE_CLEAR });
    out('题库缓存已清空', 'ok');
  });

  document.getElementById('export').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(collect(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'chaoxing-ai-answer-config.json';
    a.click();
    URL.revokeObjectURL(a.href);
  });

  document.getElementById('import').addEventListener('click', () => {
    document.getElementById('importFile').click();
  });
  document.getElementById('importFile').addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const obj = JSON.parse(await file.text());
      const r = await send({ type: MSG.SAVE_CONFIG, config: { ...collect(), ...obj } });
      cfg = r.config;
      init();
      out('配置已导入', 'ok');
    } catch (err) {
      out('导入失败：' + err.message, 'err');
    }
  });
}

init();
