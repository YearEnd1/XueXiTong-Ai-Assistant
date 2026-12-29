/* 悬浮窗固定尺寸布局回归：node test/panel-fit-regression.mjs
 * 复现「缩到特定大小后状态/看课内容压到页脚」的问题：在 300–900 × 220–1000 的尺寸矩阵下，
 * 验证固定尺寸时只有当前页签内部滚动，页头/页签/页脚始终完整，内容不溢出不覆盖；
 * 同时验证看课页的播放倍速分段按钮醒目可用（点击/方向键立即保存并高亮）。
 * 可选：CQ_UI_SHOTS=目录 输出截图。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const EDGE = [
  process.env.EDGE_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/microsoft-edge',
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

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cq-fit-v150-'));
const proc = spawn(EDGE, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1280,900',
  '--disable-site-isolation-trials', '--disable-features=IsolateOrigins,site-per-process',
  `--disable-extensions-except=${root}`, `--load-extension=${root}`,
  '--no-proxy-server', '--host-resolver-rules=MAP mooc1.chaoxing.com 127.0.0.1,MAP mooc2-ans.chaoxing.com 127.0.0.1',
  'about:blank',
], { stdio: 'ignore' });

let ws = null;
let failed = 0;
const ok = (name, cond, extra) => {
  if (cond) console.log('PASS ' + name);
  else { failed++; console.log('FAIL ' + name + (extra ? ' -> ' + extra : '')); }
};
const shotDir = process.env.CQ_UI_SHOTS || '';

try {
  const portFile = path.join(profile, 'DevToolsActivePort');
  let wsUrl = '';
  for (let i = 0; i < 120 && !wsUrl; i++) {
    await sleep(250);
    try {
      const devPort = fs.readFileSync(portFile, 'utf8').split(/\r?\n/)[0].trim();
      if (!devPort) continue;
      const list = await (await fetch(`http://127.0.0.1:${devPort}/json/list`)).json();
      const page = list.find(x => x.type === 'page');
      if (page) wsUrl = page.webSocketDebuggerUrl;
    } catch { /* Edge 尚未就绪 */ }
  }
  if (!wsUrl) throw new Error('无法获取 Edge 的 CDP 页面目标');
  ws = new WebSocket(wsUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let seq = 0;
  const pending = new Map();
  const contexts = new Map();
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    else if (m.method === 'Runtime.executionContextCreated') contexts.set(m.params.context.id, m.params.context);
    else if (m.method === 'Runtime.executionContextDestroyed') contexts.delete(m.params.executionContextId);
    else if (m.method === 'Runtime.executionContextsCleared') contexts.clear();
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
      try { last = await fn(); if (last && last.ok) return last; } catch { /* 页面切换中 */ }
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
  const topExpr = `(() => { try { return typeof CQ === 'object' && CQ.panel && typeof CQ.panel.mounted === 'function' && window.top === window && document.readyState === 'complete'; } catch (e) { return false; } })()`;
  await send('Page.navigate', { url: `http://mooc1.chaoxing.com:${httpPort}/panel-shell-top.html` });
  const ctx = await findContext(topExpr);
  if (!ctx) {
    const dbg = [];
    for (const c of Array.from(contexts.values())) { try { dbg.push({ id: c.id, origin: c.origin, url: await evaluate('location.href', c.id), probe: await evaluate('(() => { try { return { cq: typeof CQ, panel: typeof CQ === "object" && CQ && CQ.panel ? typeof CQ.panel.mounted : "none", top: window.top === window, ready: document.readyState }; } catch (e) { return String(e); } })()', c.id) }); } catch { /* ignore */ } }
    throw new Error('未找到顶层扩展隔离上下文: ' + JSON.stringify(dbg));
  }
  const mounted = await waitFor(async () => ({ ok: await evaluate(`(() => { const h = document.getElementById('cq-ai-panel-host'); return !!(h && h.shadowRoot && h.shadowRoot.querySelector('[data-card]')); })()`, ctx) }), 15000);
  if (!mounted.ok) throw new Error('悬浮窗未挂载');

  const setup = async scenario => {
    await evaluate(`(() => {
      const sh = document.getElementById('cq-ai-panel-host').shadowRoot;
      const card = sh.querySelector('[data-card]');
      if (!card.classList.contains('sized')) { card.classList.add('sized'); }
      CQ.panel.setTheme(${JSON.stringify(scenario.theme || 'sage')});
      sh.querySelector('[data-tab="${scenario.tab}"]').click();
      CQ.panel.setStatus(...${JSON.stringify(scenario.status)});
      CQ.panel.setStats(${JSON.stringify(scenario.stats || '')});
      CQ.panel.setFoot(${JSON.stringify(scenario.foot || '')});
      CQ.panel.setAutoStatus(${JSON.stringify(scenario.auto || { status: 'idle', message: '自动看课未开始' })});
      if (${JSON.stringify(scenario.speed || 0)} > 0) CQ.panel.setAutoSpeed(${JSON.stringify(scenario.speed || 0)});
      CQ.panel.showResults(${JSON.stringify(scenario.results || null)});
      return true;
    })()`, ctx);
  };
  const size = async (w, h) => {
    await evaluate(`(() => {
      const sh = document.getElementById('cq-ai-panel-host').shadowRoot;
      const card = sh.querySelector('[data-card]');
      card.style.width = '${w}px'; card.style.height = '${h}px'; card.classList.add('sized');
      return true;
    })()`, ctx);
    await evaluate(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`, ctx);
  };
  const measure = async (scrollBottom = false) => JSON.parse(await evaluate(`(() => {
    const sh = document.getElementById('cq-ai-panel-host').shadowRoot;
    const card = sh.querySelector('[data-card]');
    const pane = sh.querySelector('.pane.active');
    if (${scrollBottom}) pane.scrollTop = pane.scrollHeight; else pane.scrollTop = 0;
    const rect = e => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
    const q = s => sh.querySelector(s);
    const rr = s => { const e = q(s); return e ? rect(e) : null; };
    const vis = e => { const cs = getComputedStyle(e); const r = e.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0 && r.height > 0; };
    const kids = Array.from(pane.children).filter(vis);
    // 只量当前页签的直接内容块：结果区内部有自己的滚动容器，其按钮不属于页签级滚动范围。
    const actions = kids;
    const maxBottom = a => a.reduce((m, e) => Math.max(m, e.getBoundingClientRect().bottom), 0);
    const lastScroll = pane.scrollHeight - pane.clientHeight;
    const pcs = getComputedStyle(pane); const body = q('.body'); const bcs = getComputedStyle(body);
    return JSON.stringify({
      rect: rect(card), pane: rect(pane), foot: rr('[data-foot]'), body: rect(body), workspace: rr('.workspace'),
      tabs: rr('.tabs'), head: rr('[data-head]'),
      paneOverflowY: pcs.overflowY, paneScrollTop: pane.scrollTop, paneScrollH: pane.scrollHeight, paneClientH: pane.clientHeight,
      paneScrollW: pane.scrollWidth, paneClientW: pane.clientWidth,
      bodyOverflowY: bcs.overflowY, bodyScrollW: body.scrollWidth, bodyClientW: body.clientWidth, cardScrollW: card.scrollWidth, cardClientW: card.clientWidth,
      maxChildBottomTop: maxBottom(kids), maxActionBottomTop: maxBottom(actions),
      childRects: kids.map(e => ({ cls: e.className, r: rect(e), sh: e.scrollHeight, ch: e.clientHeight })),
      footVisible: vis(q('[data-foot]')),
      speed: rr('.speed-box'), speedActive: q('.speed-opt.active') ? q('.speed-opt.active').textContent : '',
      speedButtons: Array.from(pane.querySelectorAll('.speed-opt')).filter(vis).map(b => ({ t: b.textContent, r: rect(b), bg: getComputedStyle(b).backgroundColor, fw: getComputedStyle(b).fontWeight, aria: b.getAttribute('aria-checked') })),
      btns: rr('.btns'), results: rr('[data-results]'), rows: sh.querySelectorAll('[data-results] .row').length,
    });
  })()`, ctx));

  const pink = {
    theme: 'pink', tab: 'watch',
    status: ['未识别到题目，点击识别重试', ''],
    stats: '已识别为答题页但未提取到题目，点「识别」重试',
    foot: '模型：deepseek-flash',
    auto: { status: 'idle', message: '自动看课未开始' },
    speed: 1,
  };
  await setup(pink);

  // 1. 用户截图：约 356×331 + 粉色主题 + 两行状态 + 看课页签。
  await size(356, 331);
  let m = await measure();
  const inside = (a, b, pad = 0) => a && b && a.l >= b.l - pad && a.r <= b.r + pad && a.t >= b.t - pad && a.b <= b.b + pad;
  const overlap = (a, b) => a && b && a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;
  ok('A1. 复现尺寸 356×331 实际尺寸正确', Math.abs(m.rect.w - 356) <= 1 && Math.abs(m.rect.h - 331) <= 1, JSON.stringify(m.rect));
  ok('A2. 固定尺寸时由当前页签内部滚动（不再让内容溢出到页脚）', ['auto', 'scroll'].includes(m.paneOverflowY) && m.paneScrollTop === 0, JSON.stringify({ y: m.paneOverflowY, scrollH: m.paneScrollH, clientH: m.paneClientH }));
  ok('A3. 页签工作区与页脚完全不重叠', m.pane.b <= m.foot.t + 0.5 && m.workspace.b <= m.foot.t + 0.5, JSON.stringify({ pane: m.pane, ws: m.workspace, foot: m.foot }));
  ok('A4. 页脚完整留在卡片内，未被压缩/截断', m.footVisible && m.foot.b <= m.rect.b - 1 && m.foot.b <= m.body.b - 1 && m.foot.t >= m.body.t, JSON.stringify({ foot: m.foot, rect: m.rect, body: m.body }));
  ok('A5. 看课内容未溢出会被裁剪的区域；放不下时页签可纵向滚动', m.maxActionBottomTop <= m.pane.b + 1.5 || (['auto', 'scroll'].includes(m.paneOverflowY) && m.paneScrollH > m.paneClientH + 1), JSON.stringify({ maxTop: m.maxActionBottomTop, pane: m.pane, scrollH: m.paneScrollH }));
  const mb = await measure(true);
  ok('A6. 看课页滚到底后内容完整可见、不会越过页签底边', mb.maxActionBottomTop <= mb.pane.b + 1.5, JSON.stringify({ maxBottomAfterScroll: mb.maxActionBottomTop, paneBottom: mb.pane.b, scrollTop: mb.paneScrollTop }));
  ok('A7. 没有横向溢出', m.paneScrollW <= m.paneClientW + 1 && m.cardScrollW <= m.cardClientW + 1, JSON.stringify({ paneW: m.paneScrollW, paneC: m.paneClientW, cardW: m.cardScrollW, cardC: m.cardClientW }));
  ok('A8. 倍速分段按钮在首屏可见（无需滚动），4 个选项全部展示', inside(m.speed, m.pane, 1) && m.speedButtons.length === 4 && m.speedButtons.every(b => inside(b.r, m.speed, 1)) && m.speedButtons.every(b => b.r.w >= 32), JSON.stringify({ speed: m.speed, opts: m.speedButtons }));
  ok('A9. 选中倍速用强调色实心高亮，未选为普通轨道色', m.speedButtons[0].bg !== 'rgba(0, 0, 0, 0)' && m.speedButtons.slice(1).every(b => b.bg === 'rgba(0, 0, 0, 0)') && m.speedButtons[0].aria === 'true' && m.speedButtons[0].fw === '700', JSON.stringify(m.speedButtons));
  await shot('panel-v150-layout-356x331.png');

  // 2. 全尺寸矩阵 × 多种真实状态：无溢出、页脚固定可见、控件均可通过滚动到达。
  // 上限受真实视口约束（headless 窗口内容高度约 758，卡片 max-height ≈ 视口高度 − 8）
  const sizes = [[300, 220], [300, 333], [352, 220], [352, 280], [356, 331], [420, 240], [520, 300], [900, 220], [900, 700]];
  const results = {
    pending: [
      { index: 6, type: 'single', answer: ['A'], confidence: 0.25, reason: '选项信息缺失；按常见选项推断…' },
      { index: 1, type: 'single', answer: ['C'], confidence: 0.90, reason: 'ln 需 1-x>0 得 x<1；arcsin 需 0≤x≤2，交集 [0,1)' },
    ],
    skipped: [
      { index: 5, type: 'single', reason2: '模型未给出答案', canRetry: true },
      { index: 3, type: 'single', reason2: '模型未给出答案', canRetry: true },
      { index: 4, type: 'single', reason2: '模型未给出答案', canRetry: true },
    ],
    failed: [{ index: 2, type: 'judge', answer: ['对'], reason: '回填失败' }],
    applied: [],
  };
  const scenarios = [
    { name: 'watch-idle-wrap', theme: 'pink', tab: 'watch', status: ['未识别到题目，点击识别重试', ''], stats: '已识别为答题页但未提取到题目，点「识别」重试', foot: '模型：deepseek-flash', auto: { status: 'idle', message: '自动看课未开始' }, speed: 1 },
    { name: 'watch-running-long', theme: 'night', tab: 'watch', status: ['正在看课中，请保持页面打开', 'ok'], stats: '已识别 2 个任务点，1 个已完成，1 个进行中', foot: '模型 deepseek-chat 重试 2/5 题', auto: { active: true, status: 'running', speed: 2, finished: 1, total: 3, message: '视频播放中 22% · 2× 正在确认下一段视频是否加载完成并自动继续播放…' }, speed: 2 },
    { name: 'answer-full', theme: 'sage', tab: 'answer', status: ['已生成 8/8 题答案，8 题置信度过低未填写，可点「重试」', ''], stats: '已识别 8 题（学习通答题页）：单选题 2 多选题 2 判断题 1 填空题 2 简答题 1', foot: '模型 deepseek-flash 缓存开', results },
    { name: 'answer-empty-wrap', theme: 'lavender', tab: 'answer', status: ['当前页面未识别到题目，点「识别」重试', ''], stats: '已识别为答题页但未提取到题目，点「识别」重试', foot: '模型：deepseek-flash', results: null },
  ];
  let badLayout = [];
  let badFoot = [];
  let badReach = [];
  let badScroll = [];
  let badWidth = [];
  for (const sc of scenarios) {
    await setup(sc);
    for (const [w, h] of sizes) {
      await size(w, h);
      const x = await measure();
      const key = `${sc.name}@${w}x${h}`;
      if (!(x.rect && x.pane && x.foot && x.footVisible && x.rect.w === w && x.rect.h === h)) { badLayout.push(key + ':not-rendered'); continue; }
      if (!(x.pane.b <= x.foot.t + 0.5)) badLayout.push(key + ':' + JSON.stringify({ r: x.rect, p: x.pane, f: x.foot }));
      if (!(x.foot.t >= x.body.t && x.foot.b <= x.body.b - 0.5 && x.foot.b <= x.rect.b - 1)) badFoot.push(key + ':' + JSON.stringify({ f: x.foot, b: x.body, r: x.rect }));
      if (x.paneScrollW > x.paneClientW + 1 || x.cardScrollW > x.cardClientW + 1) badWidth.push(key);
      const canScroll = ['auto', 'scroll'].includes(x.paneOverflowY);
      if (x.maxActionBottomTop > x.pane.b + 1.5 && !(canScroll && x.paneScrollH > x.paneClientH + 1)) badLayout.push(key + ':overflows-pane w/o scroll ' + JSON.stringify({ max: x.maxActionBottomTop, paneBottom: x.pane.b, scrollH: x.paneScrollH, clientH: x.paneClientH, o: x.paneOverflowY }));
      // 当前 tab 的按钮/倍速选项/文案：真实滚动到底后最底部元素全部进视窗。
      const xb = await measure(true);
      const bottomGap = xb.maxActionBottomTop - xb.paneScrollTop;
      if (bottomGap > xb.pane.b + 1.5) badReach.push(key + ':bottom-gap ' + JSON.stringify({ max: bottomGap, paneBottom: xb.pane.b, scrollTop: xb.paneScrollTop, scrollH: xb.paneScrollH, clientH: xb.paneClientH, kids: xb.childRects }));
      if (xb.foot.b > xb.rect.b - 1 || xb.rect.t < 0) badFoot.push(key + ':after-scroll');
    }
  }
  ok('B1. 尺寸矩阵×4 状态（36 组）：页签区域不越过/覆盖页脚', badLayout.length === 0, badLayout.slice(0, 3).join(' | '));
  ok('B2. 尺寸矩阵×4 状态：页脚始终完整显示在卡片内', badFoot.length === 0, badFoot.slice(0, 3).join(' | '));
  ok('B3. 尺寸矩阵×4 状态：最小到最大均无横向溢出', badWidth.length === 0, badWidth.slice(0, 3).join(' | '));
  ok('B4. 尺寸矩阵×4 状态：所有看课/答题控件和文案滚到底后完整可见', badReach.length === 0, badReach.slice(0, 3).join(' | '));

  // 3. 倍速按钮：真实点击保存、立即高亮；方向键切换；setAutoSpeed 外部同步。
  await setup(pink);
  await size(356, 331);
  const speedState = () => evaluate(`(() => {
    const sh = document.getElementById('cq-ai-panel-host').shadowRoot;
    return { active: [...sh.querySelectorAll('.speed-opt.active')].map(b => b.dataset.speed), aria: [...sh.querySelectorAll('.speed-opt')].filter(b => b.getAttribute('aria-checked') === 'true').map(b => b.dataset.speed), tabbable: [...sh.querySelectorAll('.speed-opt')].filter(b => b.tabIndex === 0).map(b => b.dataset.speed), val: sh.querySelector('[data-auto-speed]').dataset.value };
  })()`, ctx);
  const readCfg = () => evaluate(`CQ.store.get().then(c => ({ speed: c.autoWatchSpeed }))`, ctx);
  let st = await speedState();
  ok('C1. 初始倍速由配置同步（1× 高亮且仅 1 项可 Tab 聚焦）', JSON.stringify(st.active) === '["1"]' && JSON.stringify(st.aria) === '["1"]' && JSON.stringify(st.tabbable) === '["1"]', JSON.stringify(st));
  await evaluate(`document.getElementById('cq-ai-panel-host').shadowRoot.querySelector('.speed-opt[data-speed="1.5"]').click()`, ctx);
  let cfg = await waitFor(async () => { const c = await readCfg(); return { ok: Math.abs(Number(c.speed) - 1.5) < 1e-6, c }; }, 5000, 120);
  st = await speedState();
  ok('C2. 点击 1.5×：立即高亮并保存 autoWatchSpeed=1.5', cfg.ok && JSON.stringify(st.active) === '["1.5"]' && JSON.stringify(st.aria) === '["1.5"]' && st.val === '1.5', JSON.stringify({ st, c: cfg.c }));
  await evaluate(`(() => { const b = document.getElementById('cq-ai-panel-host').shadowRoot.querySelector('.speed-opt[data-speed="1.5"]'); b.focus(); b.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })); })()`, ctx);
  cfg = await waitFor(async () => { const c = await readCfg(); return { ok: Number(c.speed) === 2, c }; }, 5000, 120);
  st = await speedState();
  ok('C3. 方向键 → 从 1.5× 切到 2× 并保存', cfg.ok && JSON.stringify(st.active) === '["2"]', JSON.stringify({ st, c: cfg.c }));
  await evaluate(`CQ.panel.setAutoSpeed(1.25)`, ctx);
  st = await speedState();
  ok('C4. 外部 setAutoSpeed(1.25) 同步高亮与 aria', JSON.stringify(st.active) === '["1.25"]' && JSON.stringify(st.aria) === '["1.25"]', JSON.stringify(st));
  await evaluate(`CQ.panel.setAutoStatus({ active: true, status: 'running', speed: 1.5, finished: 1, total: 3, message: '视频播放中' })`, ctx);
  st = await speedState();
  ok('C5. 运行状态回报 speed=1.5 时面板同步到 1.5× 高亮', JSON.stringify(st.active) === '["1.5"]' && st.val === '1.5', JSON.stringify(st));
  await shot('panel-v150-speed-pink.png');

  // 4. 松柏/夜墨黑截图，检查醒目度与深色对比。
  await setup({ ...pink, theme: 'sage', speed: 2 });
  await size(356, 331);
  await shot('panel-v150-speed-sage.png');
  await setup({ ...pink, theme: 'night', speed: 1.5 });
  await size(356, 331);
  await shot('panel-v150-speed-night.png');

  console.log(failed ? `\n${failed} FAILED` : '\nALL PASS');
  if (failed) process.exitCode = 1;
} catch (e) {
  console.error('ERROR', e && e.stack || e);
  process.exitCode = 2;
} finally {
  try { ws?.close(); } catch { /* ignore */ }
  try { proc.kill(); } catch { /* ignore */ }
  server.close();
  await sleep(500);
  for (let i = 0; i < 10; i++) {
    try { fs.rmSync(profile, { recursive: true, force: true }); break; } catch { await sleep(300); }
  }
}
