/* 悬浮窗 v1.5.0 UI 回归：node test/panel-ui-v150.mjs
 * 顶栏左「答题」右「看课」两个标签点击切换；原内容与控件完整保留；刷新后仍停留在之前选中的页签，且悬浮窗拖动位置不变。
 * 可选：设置环境变量 CQ_UI_SHOTS 指向截图输出目录。
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const EDGE = [
  process.env.EDGE_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/microsoft-edge',
  '/usr/bin/microsoft-edge-stable',
].filter(Boolean).find(p => fs.existsSync(p));
if (!EDGE) { console.error('SKIP: 未找到 Microsoft Edge'); process.exit(2); }

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const file = path.join(__dirname, path.basename(urlPath));
  if (!/\.html$/.test(urlPath) || !fs.existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(fs.readFileSync(file));
});
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
const httpPort = server.address().port;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cq-ui-v150-'));
const proc = spawn(EDGE, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1280,900',
  '--disable-site-isolation-trials', '--disable-features=IsolateOrigins,site-per-process',
  `--disable-extensions-except=${root}`, `--load-extension=${root}`,
  '--no-proxy-server', '--host-resolver-rules=MAP mooc1.chaoxing.com 127.0.0.1,MAP mooc2-ans.chaoxing.com 127.0.0.1,MAP example.test 127.0.0.1',
  'about:blank',
], { stdio: 'ignore' });

let ws = null;
let failed = 0;
const ok = (name, cond, extra) => {
  if (cond) console.log('PASS ' + name);
  else { failed++; console.log('FAIL ' + name + (extra ? ' -> ' + extra : '')); }
};
const shotDir = process.env.CQ_UI_SHOTS || '';
const themeSandbox = {};
vm.runInNewContext(fs.readFileSync(path.join(root, 'src/common/constants.js'), 'utf8'), themeSandbox);
const PANEL_THEMES = themeSandbox.CQ.PANEL_THEMES || [];
const rgb = hex => { const n = parseInt(String(hex).replace('#', ''), 16); return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`; };
let devPort = '';

try {
  const portFile = path.join(profile, 'DevToolsActivePort');
  let wsUrl = '';
  for (let i = 0; i < 120 && !wsUrl; i++) {
    await sleep(250);
    try {
      devPort = fs.readFileSync(portFile, 'utf8').split(/\r?\n/)[0].trim();
      if (!devPort) continue;
      const list = await (await fetch(`http://127.0.0.1:${devPort}/json/list`)).json();
      const page = list.find(x => x.type === 'page');
      if (page) wsUrl = page.webSocketDebuggerUrl;
    } catch { /* 浏览器尚未就绪 */ }
  }
  if (!wsUrl) throw new Error('无法获取 Edge 的 CDP 页面目标');
  ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0;
  const pending = new Map();
  let contexts = new Map();
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    else if (m.method === 'Runtime.executionContextCreated') contexts.set(m.params.context.id, m.params.context);
    else if (m.method === 'Runtime.executionContextDestroyed') contexts.delete(m.params.executionContextId);
    else if (m.method === 'Runtime.executionContextsCleared') contexts.clear();
    else if (m.method === 'Runtime.exceptionThrown') console.log('PAGE-ERROR', JSON.stringify(m.params.exceptionDetails).slice(0, 700));
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, res);
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => { if (pending.delete(id)) rej(new Error('CDP 超时: ' + method)); }, 15000);
  });
  const evaluate = async (expression, contextId) => {
    const params = { expression, returnByValue: true, awaitPromise: true };
    if (contextId) params.contextId = contextId;
    const r = await send('Runtime.evaluate', params);
    if (r.error) throw new Error(r.error.message || JSON.stringify(r.error));
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 1500));
    return r.result?.result?.value;
  };
  const waitFor = async (fn, ms = 12000, step = 250) => {
    const start = Date.now();
    let last;
    while (Date.now() - start < ms) {
      try { last = await fn(); if (last && last.ok) return last; } catch { /* 页面/上下文切换中 */ }
      await sleep(step);
    }
    return last || { ok: false };
  };
  const findContext = async (expr, ms = 20000) => {
    const start = Date.now();
    while (Date.now() - start < ms) {
      for (const c of Array.from(contexts.values())) {
        try { if (await evaluate(expr, c.id)) return c.id; } catch { /* ignore */ }
      }
      await sleep(250);
    }
    return null;
  };
  const shot = async name => {
    if (!shotDir) return;
    fs.mkdirSync(shotDir, { recursive: true });
    const r = await send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(shotDir, name), Buffer.from(r.result.data, 'base64'));
  };

  await send('Page.enable');
  await send('Runtime.enable');
  const topExpr = `(() => {
    try { return typeof CQ === 'object' && CQ.panel && typeof CQ.panel.mounted === 'function' && window.top === window && document.readyState === 'complete'; }
    catch (e) { return false; }
  })()`;

  const measureExpr = `JSON.stringify((() => {
    const h = document.getElementById('cq-ai-panel-host');
    if (!h || !h.shadowRoot) return { has: false, vw: innerWidth, vh: innerHeight };
    const sh = h.shadowRoot;
    const r = h.getBoundingClientRect();
    const rect = e => { const x = e.getBoundingClientRect(); return { left: x.left, top: x.top, right: x.right, bottom: x.bottom, width: x.width, height: x.height }; };
    const tabs = [...sh.querySelectorAll('[data-tab]')];
    const panes = [...sh.querySelectorAll('[data-pane]')];
    const q = s => !!sh.querySelector(s);
    const card = sh.querySelector('[data-card]');
    const results = sh.querySelector('[data-results]');
    const gs = sel => { const e = sh.querySelector(sel); return e ? getComputedStyle(e) : null; };
    const rOf = sel => { const e = sh.querySelector(sel); return e ? rect(e) : null; };
    const resultOverflow = results ? [...results.querySelectorAll('.row, .resbar, .row *')].filter(e => { const x = e.getBoundingClientRect(); return x.width > 0 && x.right > r.right - 6; }).length : -1;
    return {
      has: true, vw: innerWidth, vh: innerHeight, rect: rect(h),
      title: (sh.querySelector('[data-title]') || sh.querySelector('.title') || {}).textContent || '',
      cardWidth: card ? card.getBoundingClientRect().width : 0,
      cardOverflow: card ? card.scrollWidth - card.clientWidth : 0,
      theme: card ? (card.dataset.theme || '') : '',
      header: { title: rOf('.head .title'), pill: rOf('[data-pill]'), spacer: rOf('.head-spacer'), settings: rOf('[data-settings]'), block: rOf('[data-block]'), min: rOf('[data-min]'), close: rOf('[data-close]') },
      palette: card ? {
        card: gs('.card').backgroundColor, head: gs('.head').backgroundColor, accent: gs('[data-cmd="answer"]').backgroundColor,
        pillBg: gs('[data-pill]').backgroundColor, pillFg: gs('[data-pill]').color,
        tabBg: gs('.tab.active').backgroundColor, resultsBg: gs('[data-results]').backgroundColor,
        btnBg: gs('[data-cmd="rescan"]').backgroundColor, btnFg: gs('[data-cmd="rescan"]').color,
        text: gs('.stats').color, footFg: gs('[data-foot]').color,
      } : null,
      styles: (() => {
        const cs = sel => getComputedStyle(sh.querySelector(sel));
        return {
          cardBg: cs('.card').backgroundColor, headBg: cs('.head').backgroundColor, accentBg: cs('[data-cmd="answer"]').backgroundColor,
          gradients: [cs('.card').backgroundImage, cs('.head').backgroundImage, cs('[data-cmd="answer"]').backgroundImage].filter(x => x && x !== 'none')
        };
      })(),
      tabs: tabs.map(t => ({ key: t.dataset.tab, text: (t.textContent || '').replace(/\\s+/g, ' ').trim(), sel: t.getAttribute('aria-selected'), active: t.classList.contains('active'), rect: rect(t) })),
      panes: panes.map(p => ({ key: p.dataset.pane, active: p.classList.contains('active'), hidden: p.hasAttribute('hidden'), display: getComputedStyle(p).display, rect: rect(p) })),
      sized: card ? card.classList.contains('sized') : false,
      resizers: [...sh.querySelectorAll('[data-resize]')].map(e => ({ dir: e.dataset.resize, cursor: getComputedStyle(e).cursor, rect: rect(e) })),
      ctrl: {
        status: q('[data-status]'), stats: q('[data-stats]'), master: q('[data-master]'), results: q('[data-results]'),
        foot: q('[data-foot]'), auto: q('[data-auto]'), autotext: q('[data-autotext]'), block: q('[data-block]'),
        min: q('[data-min]'), close: q('[data-close]'), head: q('[data-head]'),
        cmds: [...sh.querySelectorAll('[data-cmd]')].map(b => b.dataset.cmd),
      },
      watchText: (sh.querySelector('[data-autotext]') || {}).textContent || '',
      resultRows: sh.querySelectorAll('[data-results] .row').length,
      resultOverflow,
      resultWidth: results ? results.getBoundingClientRect().width : 0,
    };
  })())`;
  const measure = async ctx => JSON.parse(await evaluate(measureExpr, ctx));

  await send('Page.navigate', { url: `http://mooc1.chaoxing.com:${httpPort}/panel-shell-top.html` });
  let topCtx = await findContext(topExpr);
  if (!topCtx) throw new Error('未找到顶层扩展隔离上下文');
  const first = await waitFor(async () => { const v = await measure(topCtx); return { ok: v.has, v }; }, 15000);
  const m0 = first.v || {};
  ok('1. 悬浮窗在真实扩展中挂载成功', m0.has === true, JSON.stringify(m0).slice(0, 300));
  ok('2. 面板标题使用新名称「学习通AI助手」', /学习通\s*AI助手/i.test(m0.title), m0.title);
  ok('3. 紧凑尺寸：卡片宽度 <= 360px、初始高度 <= 270px，且在视口内', m0.cardWidth >= 320 && m0.cardWidth <= 360 && m0.rect.height <= 270 && m0.rect.left >= 0 && m0.rect.right <= m0.vw + 1, JSON.stringify({ w: m0.cardWidth, rect: m0.rect, vw: m0.vw, overflow: m0.cardOverflow }));
  ok('3b. 60-30-10 配色：暖灰主背景 / 深松绿辅助 / 陶土橙强调，无高饱和渐变', m0.styles && m0.styles.cardBg === 'rgb(244, 245, 240)' && m0.styles.headBg === 'rgb(43, 77, 67)' && m0.styles.accentBg === 'rgb(182, 90, 54)' && m0.styles.gradients.length === 0, JSON.stringify(m0.styles));
  const hd = m0.header || {};
  ok('3c. 顶栏「已完成」状态左移紧贴标题，之间仅留 5-8px 间距', !!hd.title && !!hd.pill && (hd.pill.left - hd.title.right) >= 4 && (hd.pill.left - hd.title.right) <= 8 && hd.pill.right < hd.spacer.right && Math.abs(hd.pill.top - hd.title.top) <= 4, JSON.stringify(hd));
  ok('3d. 状态右侧到齿轮之间是可拖动空白，齿轮/屏蔽/最小化/关闭靠右排列', !!hd.settings && !!hd.block && hd.settings.left - hd.pill.right >= 50 && Math.abs(hd.settings.top - hd.block.top) <= 1 && hd.settings.right <= hd.block.left + 1 && hd.block.right <= hd.min.left + 1 && hd.min.right <= hd.close.left + 1 && hd.close.right <= m0.rect.right - 6, JSON.stringify(hd));
  const gearMeta = JSON.parse(await evaluate(`JSON.stringify((() => {
    const sr = document.getElementById('cq-ai-panel-host').shadowRoot;
    const g = sr.querySelector('[data-settings]');
    const head = sr.querySelector('[data-head]');
    const h = document.getElementById('cq-ai-panel-host');
    const r0 = h.getBoundingClientRect();
    const gr = g.getBoundingClientRect();
    const opt = (x, y, type) => ({ bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, pointerId: 21, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerType: 'mouse' });
    g.dispatchEvent(new PointerEvent('pointerdown', opt(gr.left + gr.width / 2, gr.top + gr.height / 2, 'pointerdown')));
    head.dispatchEvent(new PointerEvent('pointermove', opt(gr.left + 130, gr.top + 90, 'pointermove')));
    g.dispatchEvent(new PointerEvent('pointerup', opt(gr.left + 130, gr.top + 90, 'pointerup')));
    const r1 = h.getBoundingClientRect();
    return { type: g.getAttribute('type'), aria: g.getAttribute('aria-label'), title: g.getAttribute('title'), svg: !!g.querySelector('svg'), moved: Math.abs(r1.left - r0.left) > 1 || Math.abs(r1.top - r0.top) > 1 };
  })())`, topCtx));
  ok('3e. 顶栏小齿轮是标准按钮：有 aria-label/title「打开设置」与 SVG 图标，在按钮上按下拖动不会移动面板', gearMeta.type === 'button' && gearMeta.aria === '打开设置' && gearMeta.title === '打开设置' && gearMeta.svg === true && gearMeta.moved === false, JSON.stringify(gearMeta));
  ok('3f. 主题系统内置 7 套配色，默认 sage（松柏）', PANEL_THEMES.length === 7 && PANEL_THEMES[0].id === 'sage' && m0.theme === 'sage' && typeof PANEL_THEMES[0].label === 'string' && PANEL_THEMES[0].label.includes('松柏'), JSON.stringify(PANEL_THEMES.map(t => t.id)));
  ok('4. 顶栏恰好两个标签，左「答题」右「看课」', m0.tabs && m0.tabs.length === 2 && m0.tabs[0].key === 'answer' && /答题/.test(m0.tabs[0].text) && m0.tabs[1].key === 'watch' && /看课/.test(m0.tabs[1].text) && m0.tabs[0].rect.right < m0.tabs[1].rect.left, JSON.stringify(m0.tabs));
  const pAns0 = (m0.panes || []).find(p => p.key === 'answer') || {};
  const pWatch0 = (m0.panes || []).find(p => p.key === 'watch') || {};
  ok('5. 初始只显示答题页：答题标签选中，看课隐藏且不可见', m0.tabs[0].active === true && m0.tabs[0].sel === 'true' && m0.tabs[1].active === false && m0.tabs[1].sel === 'false' && pAns0.active === true && pAns0.display !== 'none' && pAns0.rect.width > 300 && pAns0.rect.height > 80 && pWatch0.active === false && pWatch0.hidden === true && pWatch0.display === 'none', JSON.stringify({ tabs: m0.tabs, panes: m0.panes }));
  const needCmds = ['rescan', 'answer', 'retry', 'apply', 'clear', 'submit', 'paste', 'autowatch', 'block'];
  ok('6. 原有答题内容与控件完整保留（识别/答题/重试/应用/清空/交卷/粘贴/自动看课/屏蔽）', needCmds.every(c => m0.ctrl.cmds.includes(c)) && m0.ctrl.status && m0.ctrl.stats && m0.ctrl.master && m0.ctrl.results && m0.ctrl.foot && m0.ctrl.auto && m0.ctrl.autotext && m0.ctrl.block && m0.ctrl.head, JSON.stringify(m0.ctrl));

  // 给结果区塞入多条样例，检查窄载体下的结果排版（不破坏任何既有功能）
  await evaluate(`(() => { CQ.panel.showResults({ pending: [
    { index: 1, type: 'single', answer: ['B'], confidence: 0.92, reason: '题干问的是城市，B 为正确选项。' },
    { index: 2, type: 'multiple', answer: ['A', 'C', 'D'], confidence: 0.86, reason: '逐项核对教材定义后，A、C、D 描述正确，B 与题干矛盾。' },
    { index: 3, type: 'fill', answer: ['10', '1'], confidence: 0.81, reason: '两个空的答案依次为 10 和 1。' }
  ], applied: [], skipped: [], failed: [] }); return true; })()`, topCtx);
  await sleep(200);
  const mRes = await measure(topCtx);
  ok('7. 答题结果区可见、数据完整、三题样例高度 <= 430px 且没有横向溢出', mRes.resultRows === 3 && mRes.resultWidth > 100 && mRes.resultOverflow === 0 && mRes.cardOverflow <= 0 && mRes.rect.height <= 430, JSON.stringify({ rows: mRes.resultRows, height: mRes.rect.height, resultWidth: mRes.resultWidth, resultOverflow: mRes.resultOverflow, cardOverflow: mRes.cardOverflow, resultRect: mRes.panes.find(p => p.key === 'answer')?.rect }));

  // 回归：真实回填结果会分到 pending/applied/skipped/failed 不同数组，且数组内部顺序未必等于题号。
  // 无论输入怎样分桶/乱序，界面列表和「文本/复制全部」都必须按题号 1..N 升序，且每题状态正确。
  const disordered = {
    pending: [
      { index: 6, type: 'single', answer: ['A'], confidence: 0.25, reason: '第 6 题的说明' },
      { index: 1, type: 'single', answer: ['C'], confidence: 0.90, reason: '第 1 题的说明' }
    ],
    applied: [],
    skipped: [
      { index: 5, type: 'single', reason2: '模型未给出答案', canRetry: true },
      { index: 3, type: 'single', reason2: '模型未给出答案', canRetry: true },
      { index: 4, type: 'single', reason2: '模型未给出答案', canRetry: true }
    ],
    failed: [{ index: 2, type: 'judge', answer: ['对'], reason: '回填失败' }]
  };
  await evaluate(`(() => { CQ.panel.showResults(${JSON.stringify(disordered)}); return true; })()`, topCtx);
  await sleep(150);
  const resultOrder = JSON.parse(await evaluate(`JSON.stringify((() => {
    const sh = document.getElementById('cq-ai-panel-host').shadowRoot;
    const dom = Array.from(sh.querySelectorAll('[data-results] [data-row-idx]')).map(e => ({ index: Number(e.getAttribute('data-row-idx')), cls: e.className, text: e.textContent }));
    sh.querySelector('[data-plain]').click();
    const plain = (sh.querySelector('.copy-plain') || {}).textContent || '';
    sh.querySelector('[data-plain]').click();
    return { dom, plain };
  })())`, topCtx));
  const domOrder = resultOrder.dom.map(r => r.index).join(',');
  const plainLines = resultOrder.plain.split('\n');
  const plainOrder = plainLines.map(line => (line.match(/^(\d+)\./) || [])[1]).join(',');
  const cls = Object.fromEntries(resultOrder.dom.map(r => [r.index, r.cls]));
  ok('7b. 结果列表与纯文本/复制全部均按题号升序，跨状态桶乱序也不改变答案与状态', domOrder === '1,2,3,4,5,6' && plainOrder === '1,2,3,4,5,6' && /\bpend\b/.test(cls[1]) && /\bfail\b/.test(cls[2]) && /\bskip\b/.test(cls[3]) && /\bskip\b/.test(cls[4]) && /\bskip\b/.test(cls[5]) && /\bpend\b/.test(cls[6]) && /^1\. C/.test(plainLines[0]) && /^2\./.test(plainLines[1]) && /^6\. A/.test(plainLines[5]), JSON.stringify(resultOrder));

  // 恢复三题样例供后续尺寸/主题/截图测试使用
  await evaluate(`(() => { CQ.panel.showResults({ pending: [
    { index: 1, type: 'single', answer: ['B'], confidence: 0.92, reason: '题干问的是城市，B 为正确选项。' },
    { index: 2, type: 'multiple', answer: ['A', 'C', 'D'], confidence: 0.86, reason: '逐项核对教材定义后，A、C、D 描述正确，B 与题干矛盾。' },
    { index: 3, type: 'fill', answer: ['10', '1'], confidence: 0.81, reason: '两个空的答案依次为 10 和 1。' }
  ], applied: [], skipped: [], failed: [] }); return true; })()`, topCtx);
  await sleep(200);
  await sleep(250);
  await shot('panel-v150-answer.png');

  // 先拖动悬浮窗（沿用既有 uiPos 保存逻辑），再切到看课并刷新
  const dragExpr = `JSON.stringify((() => {
    const h = document.getElementById('cq-ai-panel-host');
    const head = h.shadowRoot.querySelector('[data-head]');
    const r0 = h.getBoundingClientRect();
    const opt = (x, y, type) => ({ bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 7, button: 0, buttons: type === 'pointerup' ? 0 : 1 });
    head.dispatchEvent(new PointerEvent('pointerdown', opt(r0.left + 80, r0.top + 15, 'pointerdown')));
    head.dispatchEvent(new PointerEvent('pointermove', opt(180, 260, 'pointermove')));
    head.dispatchEvent(new PointerEvent('pointerup', opt(180, 260, 'pointerup')));
    const r1 = h.getBoundingClientRect();
    return { x0: r0.left, y0: r0.top, x1: r1.left, y1: r1.top };
  })())`;
  const dragged = JSON.parse(await evaluate(dragExpr, topCtx));
  const savedPos = await waitFor(async () => {
    const v = JSON.parse(await evaluate(`chrome.storage.local.get('cqConfig').then(d => JSON.stringify(d.cqConfig && d.cqConfig.uiPos || null))`, topCtx));
    return { ok: !!v && Math.abs(v.x - dragged.x1) <= 2 && Math.abs(v.y - dragged.y1) <= 2, v };
  }, 5000);
  ok('8. 拖到新位置后既有 uiPos 持久化逻辑正常', savedPos.ok === true && Math.abs(dragged.x1 - 100) <= 2, JSON.stringify({ dragged, saved: savedPos.v }));

  const clickTab = async key => evaluate(`(() => { const h = document.getElementById('cq-ai-panel-host'); const b = h && h.shadowRoot && h.shadowRoot.querySelector('[data-tab="${key}"]'); if (!b) return false; b.click(); return true; })()`, topCtx);
  ok('9. 点击顶栏右侧「看课」标签', await clickTab('watch'));
  await sleep(250);
  const mWatch = await measure(topCtx);
  const wA = (mWatch.panes || []).find(p => p.key === 'answer') || {};
  const wW = (mWatch.panes || []).find(p => p.key === 'watch') || {};
  const storedTab1 = await evaluate(`sessionStorage.getItem('cqPanelActiveTab')`, topCtx);
  ok('10. 点击「看课」后仅显示看课页：标签高亮/aria 正确，看课按钮与状态可见', mWatch.tabs[1].active === true && mWatch.tabs[1].sel === 'true' && mWatch.tabs[0].active === false && mWatch.tabs[0].sel === 'false' && wW.active === true && wW.hidden === false && wW.display !== 'none' && wW.rect.width > 300 && wW.rect.height > 60 && wA.active === false && wA.hidden === true && wA.display === 'none' && mWatch.ctrl.auto === true && mWatch.ctrl.cmds.includes('autowatch'), JSON.stringify({ tabs: mWatch.tabs, panes: mWatch.panes, watchText: mWatch.watchText }));
  ok('11. 当前页签写入 sessionStorage=cqPanelActiveTab:watch', storedTab1 === 'watch', String(storedTab1));
  ok('12. 切换标签后悬浮窗未被移动（位置不变）', Math.abs(mWatch.rect.left - dragged.x1) <= 2 && Math.abs(mWatch.rect.top - dragged.y1) <= 2, JSON.stringify({ before: dragged, after: { left: mWatch.rect.left, top: mWatch.rect.top } }));
  await shot('panel-v150-watch.png');

  // 刷新同一页面：仍停在看课标签，且悬浮窗保持在拖动后的位置
  contexts = new Map();
  await send('Page.navigate', { url: `http://mooc1.chaoxing.com:${httpPort}/panel-shell-top.html` });
  topCtx = await findContext(topExpr);
  if (!topCtx) throw new Error('刷新后未找到顶层扩展隔离上下文');
  const second = await waitFor(async () => { const v = await measure(topCtx); return { ok: v.has, v }; }, 15000);
  const m2 = second.v || {};
  const qA = (m2.panes || []).find(p => p.key === 'answer') || {};
  const qW = (m2.panes || []).find(p => p.key === 'watch') || {};
  const storedTab2 = await evaluate(`sessionStorage.getItem('cqPanelActiveTab')`, topCtx);
  ok('13. 刷新网页后仍停留在「看课」页（不回到答题页），答题隐藏', m2.has === true && storedTab2 === 'watch' && m2.tabs[1].active === true && m2.tabs[1].sel === 'true' && m2.tabs[0].active === false && qW.active === true && qW.hidden === false && qW.display !== 'none' && qW.rect.width > 300 && qW.rect.height > 60 && qA.active === false && qA.hidden === true && qA.display === 'none', JSON.stringify({ storedTab2, tabs: m2.tabs, panes: m2.panes }));
  ok('14. 刷新后悬浮窗位置保持不变（≈拖动后位置）', Math.abs(m2.rect.left - dragged.x1) <= 2 && Math.abs(m2.rect.top - dragged.y1) <= 2, JSON.stringify({ expected: { left: dragged.x1, top: dragged.y1 }, actual: { left: m2.rect.left, top: m2.rect.top } }));
  ok('15. 刷新后卡片/看课内容仍在视口内且没有溢出', m2.rect.left >= -1 && m2.rect.top >= -1 && m2.rect.right <= m2.vw + 1 && m2.rect.bottom <= m2.vh + 1 && m2.cardOverflow <= 0 && m2.ctrl.auto === true, JSON.stringify({ rect: m2.rect, vw: m2.vw, vh: m2.vh, overflow: m2.cardOverflow }));
  await sleep(250);
  await shot('panel-v150-watch-after-reload.png');

  // 再点回答题：仍可正常切换，状态持久
  ok('16. 刷新后点击顶栏左侧「答题」切回', await clickTab('answer'));
  await sleep(250);
  const mBack = await measure(topCtx);
  const bA = (mBack.panes || []).find(p => p.key === 'answer') || {};
  const bW = (mBack.panes || []).find(p => p.key === 'watch') || {};
  const storedTab3 = await evaluate(`sessionStorage.getItem('cqPanelActiveTab')`, topCtx);
  ok('17. 切回答题后只显示答题页，原识别/答题控件仍在', mBack.tabs[0].active === true && mBack.tabs[0].sel === 'true' && mBack.tabs[1].active === false && bA.active === true && bA.hidden === false && bA.display !== 'none' && bA.rect.width > 300 && bW.active === false && bW.hidden === true && bW.display === 'none' && mBack.ctrl.cmds.includes('answer') && mBack.ctrl.cmds.includes('apply') && mBack.ctrl.cmds.includes('submit') && storedTab3 === 'answer', JSON.stringify({ storedTab3, tabs: mBack.tabs, panes: mBack.panes }));
  ok('18. 切回答题后悬浮窗位置依旧未变', Math.abs(mBack.rect.left - dragged.x1) <= 2 && Math.abs(mBack.rect.top - dragged.y1) <= 2, JSON.stringify({ left: mBack.rect.left, top: mBack.rect.top }));

  // 手动调整大小：四条边 + 四个角的热区，保存/刷新恢复，方向、最小/最大值与视口约束
  const resDirs = (m0.resizers || []).map(r => r.dir);
  const resCursor = Object.fromEntries((m0.resizers || []).map(r => [r.dir, r.cursor]));
  ok('19. 有上下左右四条边和四个角共 8 个拖动热区', ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].every(d => resDirs.includes(d)) && resDirs.length === 8, JSON.stringify(m0.resizers));
  ok('19b. 各热区的缩放光标方向正确', resCursor.e === 'ew-resize' && resCursor.w === 'ew-resize' && resCursor.n === 'ns-resize' && resCursor.s === 'ns-resize' && resCursor.nw === 'nwse-resize' && resCursor.se === 'nwse-resize' && resCursor.ne === 'nesw-resize' && resCursor.sw === 'nesw-resize', JSON.stringify(resCursor));

  const resizeBy = async (dir, dx, dy) => {
    const expr = `JSON.stringify((() => {
      const h = document.getElementById('cq-ai-panel-host');
      const g = h && h.shadowRoot && h.shadowRoot.querySelector('[data-resize="${dir}"]');
      const card = h && h.shadowRoot && h.shadowRoot.querySelector('[data-card]');
      if (!g) return { missing: true };
      const r0 = h.getBoundingClientRect();
      const gb = g.getBoundingClientRect();
      const sx = gb.left + gb.width / 2, sy = gb.top + gb.height / 2;
      const opt = (x, y, type) => ({ bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, pointerId: 13, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerType: 'mouse' });
      g.dispatchEvent(new PointerEvent('pointerdown', opt(sx, sy, 'pointerdown')));
      g.dispatchEvent(new PointerEvent('pointermove', opt(sx + (${dx}), sy + (${dy}), 'pointermove')));
      g.dispatchEvent(new PointerEvent('pointerup', opt(sx + (${dx}), sy + (${dy}), 'pointerup')));
      const r1 = h.getBoundingClientRect();
      const box = r => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height });
      return { dir: '${dir}', r0: box(r0), r1: box(r1), vw: innerWidth, vh: innerHeight, sized: card.classList.contains('sized'), inlineW: card.style.width, inlineH: card.style.height };
    })())`;
    return JSON.parse(await evaluate(expr, topCtx));
  };
  const readCfg = async () => JSON.parse(await evaluate(`chrome.storage.local.get('cqConfig').then(d => JSON.stringify(d.cqConfig || null))`, topCtx));
  const waitCfg = async pred => {
    const start = Date.now(); let c = null;
    while (Date.now() - start < 5000) { try { c = await readCfg(); if (c && pred(c)) return { ok: true, c }; } catch { /* 页面切换中 */ } await sleep(120); }
    return { ok: false, c };
  };
  const baseR = mBack.rect;
  const eRes = await resizeBy('e', 120, 0);
  ok('20. 拖动右边缘 +120px：宽度增加 120、高度与位置不变', Math.abs(eRes.r1.width - (baseR.width + 120)) <= 2 && Math.abs(eRes.r1.height - baseR.height) <= 2 && Math.abs(eRes.r1.left - baseR.left) <= 2 && Math.abs(eRes.r1.top - baseR.top) <= 2 && eRes.sized === true, JSON.stringify(eRes));
  const eSaved = await waitCfg(c => c.uiSize && Math.abs(c.uiSize.w - eRes.r1.width) <= 2);
  const sRes = await resizeBy('s', 0, 100);
  ok('21. 再拖动下边缘 +100px：高度增加 100、宽度与位置不变', eSaved.ok === true && Math.abs(sRes.r1.width - eRes.r1.width) <= 2 && Math.abs(sRes.r1.height - (eRes.r1.height + 100)) <= 2 && Math.abs(sRes.r1.left - eRes.r1.left) <= 2 && Math.abs(sRes.r1.top - eRes.r1.top) <= 2, JSON.stringify({ eSaved: eSaved.c && eSaved.c.uiSize, sRes }));
  const sSaved = await waitCfg(c => c.uiSize && c.uiPos && Math.abs(c.uiSize.w - sRes.r1.width) <= 2 && Math.abs(c.uiSize.h - sRes.r1.height) <= 2 && Math.abs(c.uiPos.x - sRes.r1.left) <= 2 && Math.abs(c.uiPos.y - sRes.r1.top) <= 2);
  ok('22. 调整后的 uiSize 与 uiPos 保存到配置', sSaved.ok === true, JSON.stringify({ saved: sSaved.c && { uiSize: sSaved.c.uiSize, uiPos: sSaved.c.uiPos }, r1: sRes.r1 }));

  contexts = new Map();
  await send('Page.navigate', { url: `http://mooc1.chaoxing.com:${httpPort}/panel-shell-top.html` });
  topCtx = await findContext(topExpr);
  if (!topCtx) throw new Error('调整尺寸刷新后未找到顶层扩展隔离上下文');
  const sizedFirst = await waitFor(async () => { const v = await measure(topCtx); return { ok: v.has, v }; }, 15000);
  const mSz = sizedFirst.v || {};
  ok('23. 刷新页面后手动尺寸与位置均恢复', mSz.has === true && mSz.sized === true && Math.abs(mSz.rect.width - sRes.r1.width) <= 2 && Math.abs(mSz.rect.height - sRes.r1.height) <= 2 && Math.abs(mSz.rect.left - sRes.r1.left) <= 2 && Math.abs(mSz.rect.top - sRes.r1.top) <= 2, JSON.stringify({ expected: sRes.r1, actual: mSz.rect, sized: mSz.sized }));
  // 等首轮多框架聚合与配置同步落定后再注入样例结果，避免把聚合快照到达误当成渲染失败
  await sleep(1200);
  await evaluate(`(() => { CQ.panel.showResults({ pending: [
    { index: 1, type: 'single', answer: ['B'], confidence: 0.92, reason: '题干问的是城市，B 为正确选项。' },
    { index: 2, type: 'multiple', answer: ['A', 'C', 'D'], confidence: 0.86, reason: '逐项核对教材定义后，A、C、D 描述正确，B 与题干矛盾。' },
    { index: 3, type: 'fill', answer: ['10', '1'], confidence: 0.81, reason: '两个空的答案依次为 10 和 1。' }
  ], applied: [], skipped: [], failed: [] }); return true; })()`, topCtx);
  await sleep(250);
  const mSzRes = await measure(topCtx);
  ok('23b. 手动加高后结果区自适应铺满高度、不撑破卡片且无横向溢出', mSzRes.resultRows === 3 && Math.abs(mSzRes.rect.height - sRes.r1.height) <= 2 && mSzRes.cardOverflow <= 0 && mSzRes.resultOverflow === 0, JSON.stringify({ rows: mSzRes.resultRows, rect: mSzRes.rect, overflow: mSzRes.cardOverflow, resultOverflow: mSzRes.resultOverflow }));
  await shot('panel-v150-resized.png');

  const wRes = await resizeBy('w', 60, 0);
  ok('24. 拖动左边缘向右 60px：宽度减 60、左边缘右移 60、右边缘不动', Math.abs(wRes.r1.width - (mSz.rect.width - 60)) <= 2 && Math.abs(wRes.r1.left - (mSz.rect.left + 60)) <= 2 && Math.abs(wRes.r1.right - mSz.rect.right) <= 2 && Math.abs(wRes.r1.top - mSz.rect.top) <= 2 && Math.abs(wRes.r1.height - mSz.rect.height) <= 2, JSON.stringify(wRes));
  const nRes = await resizeBy('n', 0, 50);
  ok('25. 拖动上边缘向下 50px：高度减 50、上边缘下移 50、下边缘不动', Math.abs(nRes.r1.width - wRes.r1.width) <= 2 && Math.abs(nRes.r1.height - (wRes.r1.height - 50)) <= 2 && Math.abs(nRes.r1.top - (wRes.r1.top + 50)) <= 2 && Math.abs(nRes.r1.bottom - wRes.r1.bottom) <= 2, JSON.stringify(nRes));
  const nwRes = await resizeBy('nw', -30, -20);
  ok('26. 拖动左上角同步改变宽高与位置（对边固定）', Math.abs(nwRes.r1.width - (nRes.r1.width + 30)) <= 2 && Math.abs(nwRes.r1.left - (nRes.r1.left - 30)) <= 2 && Math.abs(nwRes.r1.right - nRes.r1.right) <= 2 && Math.abs(nwRes.r1.height - (nRes.r1.height + 20)) <= 2 && Math.abs(nwRes.r1.top - (nRes.r1.top - 20)) <= 2 && Math.abs(nwRes.r1.bottom - nRes.r1.bottom) <= 2, JSON.stringify(nwRes));
  const eMin = await resizeBy('e', -5000, 0);
  const mMin = await measure(topCtx);
  ok('27. 缩到最小时宽度钳制为 300px，窄宽度下无横向溢出', Math.abs(eMin.r1.width - 300) <= 1 && Math.abs(eMin.r1.height - nwRes.r1.height) <= 2 && Math.abs(eMin.r1.left - nwRes.r1.left) <= 2 && mMin.cardOverflow <= 0 && mMin.resultOverflow === 0, JSON.stringify({ rect: eMin.r1, overflow: mMin.cardOverflow, resultOverflow: mMin.resultOverflow }));
  const eMax = await resizeBy('e', 5000, 0);
  ok('28. 放到最大时宽度钳制为 900px 且仍在视口内', Math.abs(eMax.r1.width - 900) <= 1 && Math.abs(eMax.r1.left - eMin.r1.left) <= 2 && eMax.r1.right <= eMax.vw + 1 && eMax.r1.bottom <= eMax.vh + 1, JSON.stringify(eMax));
  const sMin = await resizeBy('s', 0, -5000);
  ok('29. 拖动下边缘向上过量时高度钳制为 220px，上边缘不动', Math.abs(sMin.r1.height - 220) <= 1 && Math.abs(sMin.r1.top - eMax.r1.top) <= 2 && Math.abs(sMin.r1.width - eMax.r1.width) <= 2, JSON.stringify(sMin));

  // 主题换肤：通过设置写入 panelTheme，经 chrome.storage.onChanged 实时刷新面板
  const setTheme = async id => evaluate(`chrome.storage.local.get('cqConfig').then(d => chrome.storage.local.set({ cqConfig: Object.assign({}, d.cqConfig || {}, { panelTheme: ${JSON.stringify(id)} }) }).then(() => true))`, topCtx);
  let themeBad = '';
  for (const th of PANEL_THEMES) {
    await setTheme(th.id);
    const tr = await waitFor(async () => { const m = await measure(topCtx); return { ok: m.theme === th.id && m.palette && m.palette.card === rgb(th.colors.main) && m.palette.head === rgb(th.colors['secondary-deep']) && m.palette.accent === rgb(th.colors.accent), m }; }, 5000, 120);
    // 主题切换带 .12s CSS 过渡；核心颜色先到不代表所有子元素过渡已结束，等过渡完成后再取最终色值。
    await sleep(350);
    const m = tr.ok ? await measure(topCtx) : (tr.m || {}); const p = m.palette || {}; const c = th.colors || {};
    const cond = m.theme === th.id && p.card === rgb(c.main) && p.head === rgb(c['secondary-deep']) && p.accent === rgb(c.accent) &&
      p.pillBg === rgb(c['pill-ok-bg']) && p.pillFg === rgb(c['pill-ok-fg']) && p.tabBg === rgb(c['active-tab-bg']) &&
      p.btnBg === rgb(c['btn-bg']) && p.btnFg === rgb(c['btn-fg']) && m.resultRows === 3 && m.cardOverflow <= 0;
    if (!cond && !themeBad) themeBad = th.id + ' -> ' + JSON.stringify({ theme: m.theme, p, rows: m.resultRows, overflow: m.cardOverflow }) + ' expected ' + JSON.stringify({ main: rgb(c.main), head: rgb(c['secondary-deep']), accent: rgb(c.accent), pill: rgb(c['pill-ok-bg']), tab: rgb(c['active-tab-bg']), btn: rgb(c['btn-bg']) });
  }
  ok('30. 7 套主题（含黑白灰/深色）逐一切换：主背景、顶栏、强调色、药丸、标签、按钮实时换肤且结果内容不丢失、不溢出', themeBad === '', themeBad);
  await setTheme('sage');
  const backR = await waitFor(async () => { const m = await measure(topCtx); return { ok: m.theme === 'sage' && m.palette.accent === rgb(PANEL_THEMES[0].colors.accent), m }; }, 5000, 120);
  ok('31. 换回默认松柏配色正常生效', backR.ok === true && backR.m.palette.card === rgb(PANEL_THEMES[0].colors.main), JSON.stringify(backR.m && backR.m.theme));
  // 深色主题刷新后仍保留；随后点击顶栏小齿轮打开设置页
  await setTheme('night');
  const nightSet = await waitFor(async () => { const m = await measure(topCtx); return { ok: m.theme === 'night' && m.palette.accent === rgb('#2E74C4'), m }; }, 5000, 120);
  // 截图用默认紧凑尺寸（清掉前面缩放测试留下的 900×220），同时仍验证刷新后深色主题持久化
  await evaluate(`chrome.storage.local.get('cqConfig').then(d => chrome.storage.local.set({ cqConfig: Object.assign({}, d.cqConfig || {}, { uiSize: null, uiPos: null }) }).then(() => true))`, topCtx);
  await sleep(300);
  contexts = new Map();
  await send('Page.navigate', { url: `http://mooc1.chaoxing.com:${httpPort}/panel-shell-top.html` });
  topCtx = await findContext(topExpr);
  if (!topCtx) throw new Error('主题持久化刷新后未找到顶层扩展隔离上下文');
  const nightReloaded = await waitFor(async () => { const v = await measure(topCtx); return { ok: v.has && v.theme === 'night', v }; }, 15000);
  ok('32. 选择夜墨黑（深色）后刷新页面仍保持深色主题且配色正确', nightSet.ok === true && nightReloaded.ok === true && nightReloaded.v.palette.card === rgb('#15181D') && nightReloaded.v.palette.head === rgb('#0B0E13') && nightReloaded.v.palette.btnBg === rgb('#222D3B'), JSON.stringify({ set: nightSet.m && nightSet.m.theme, reloaded: nightReloaded.v && { theme: nightReloaded.v.theme, card: nightReloaded.v.palette.card } }));
  if (shotDir) {
    await sleep(250);
    await shot('panel-v150-night.png');
  }

  const optUrl = await evaluate(`chrome.runtime.getURL('src/options/options.html')`, topCtx);
  const listTargets = async () => (await (await fetch(`http://127.0.0.1:${devPort}/json/list`)).json());
  const beforeTargets = (await listTargets()).filter(t => String(t.url).includes('/src/options/options.html')).length;
  await evaluate(`(() => { const b = document.getElementById('cq-ai-panel-host').shadowRoot.querySelector('[data-settings]'); b.click(); return true; })()`, topCtx);
  let gearOpened = false;
  for (let i = 0; i < 30 && !gearOpened; i++) {
    await sleep(250);
    gearOpened = (await listTargets()).some(t => String(t.url).includes('/src/options/options.html') && t.type === 'page');
  }
  ok('33. 点击悬浮窗顶栏小齿轮会打开设置页（edge-extension://.../src/options/options.html）', gearOpened && beforeTargets === 0 && String(optUrl).startsWith('chrome-extension://') && String(optUrl).endsWith('/src/options/options.html'), JSON.stringify({ gearOpened, beforeTargets, optUrl }));

  // 在同一个 CDP 目标导航到设置页，验证主题选择器、预览和自动保存
  contexts = new Map();
  await send('Page.navigate', { url: optUrl });
  const optExpr = `(() => { try { return document.readyState === 'complete' && !!document.getElementById('panelTheme') && document.querySelectorAll('#panelTheme option').length === 7; } catch (e) { return false; } })()`;
  const optCtx = await findContext(optExpr);
  if (!optCtx) throw new Error('未找到设置页上下文');
  const opt0 = JSON.parse(await evaluate(`JSON.stringify((() => {
    const s = document.getElementById('panelTheme'); const p = document.getElementById('themePreview');
    return { value: s && s.value, opts: s ? [...s.options].map(o => ({ v: o.value, t: o.textContent })) : [], preview: p && p.dataset.theme, previewMain: p && p.style.getPropertyValue('--main'), stored: null };
  })())`, optCtx));
  await waitFor(async () => { const r = JSON.parse(await evaluate(`JSON.stringify((() => { const p = document.getElementById('themePreview'); return { ok: p && p.dataset.theme === 'night', v: p && p.dataset.theme }; })())`, optCtx)); return r; }, 5000, 120);
  const optReady = JSON.parse(await evaluate(`JSON.stringify((() => { const s = document.getElementById('panelTheme'); const p = document.getElementById('themePreview'); return { value: s.value, preview: p.dataset.theme, main: p.style.getPropertyValue('--main'), opts: [...s.options].map(o => ({ v: o.value, t: o.textContent })) }; })())`, optCtx));
  ok('34. 设置页主题下拉含 7 套配色、中文名称清晰，当前选中持久化的「夜墨黑（深色）」，预览同步显示', optReady.opts.length === 7 && optReady.opts.map(o => o.v).join(',') === 'sage,mono,blue,violet,pink,amber,night' && optReady.opts[1].t.includes('黑白灰') && optReady.opts[6].t.includes('夜墨黑') && optReady.value === 'night' && optReady.preview === 'night' && String(optReady.main).toLowerCase() === '#15181d', JSON.stringify({ opt0, optReady }));

  const changed = await evaluate(`(() => { const s = document.getElementById('panelTheme'); s.value = 'mono'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`, optCtx);
  const monoWait = await waitFor(async () => {
    const r = JSON.parse(await evaluate(`new Promise(resolve => { const p = document.getElementById('themePreview'); chrome.storage.local.get('cqConfig').then(d => resolve(JSON.stringify({ preview: p && p.dataset.theme, main: p && p.style.getPropertyValue('--main'), stored: d.cqConfig && d.cqConfig.panelTheme }))); })`, optCtx));
    return { ok: r.preview === 'mono' && r.stored === 'mono', r };
  }, 8000, 200);
  ok('35. 设置页选择「黑白灰」后预览立即变色，并自动保存 panelTheme=mono 到 chrome.storage', changed === true && monoWait.ok === true && String(monoWait.r.main).toLowerCase() === '#f5f5f5', JSON.stringify(monoWait));
  if (shotDir) {
    await evaluate(`document.getElementById('panelTheme').scrollIntoView({ block: 'center' }); true`, optCtx);
    await sleep(400);
    await shot('options-v150-themes.png');
  }

  // 重载学习通页面，验证设置页保存后的主题真正作用于悬浮窗
  contexts = new Map();
  await send('Page.navigate', { url: `http://mooc1.chaoxing.com:${httpPort}/panel-shell-top.html` });
  topCtx = await findContext(topExpr);
  const monoReloaded = await waitFor(async () => { const v = await measure(topCtx); return { ok: v.has && v.theme === 'mono', v }; }, 15000);
  ok('36. 设置页保存的「黑白灰」回到学习通页面后生效（黑顶栏/灰白底/深色按钮）', monoReloaded.ok === true && monoReloaded.v.palette.card === rgb('#F5F5F5') && monoReloaded.v.palette.head === rgb('#1E1E1E') && monoReloaded.v.palette.accent === rgb('#2B2B2B'), JSON.stringify(monoReloaded.v && { theme: monoReloaded.v.theme, p: monoReloaded.v.palette }));
} catch (err) {
  failed++;
  console.error('FAIL 测试执行异常: ' + (err && err.stack || err));
} finally {
  try { ws?.close(); } catch {}
  try { proc.kill(); } catch {}
  if (process.platform === 'win32' && proc.pid) {
    try { spawnSync('taskkill', ['/pid', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch {}
  }
  try { server.close(); } catch {}
  await sleep(600);
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 }); } catch {}
}
if (failed) process.exit(1);
console.log('PANEL UI v1.5.0 ALL PASS');
process.exit(0);
