/* 悬浮窗跨 iframe 托管回归测试：node test/panel-shell-regression.mjs
 * 依赖本机 Microsoft Edge（或通过 EDGE_PATH 指定），不联网（仅本机 127.0.0.1 静态服务）。
 * 场景：顶层 mooc1.chaoxing.com 页面内嵌跨域子 iframe（mooc2-ans.chaoxing.com）的 5 题填空题页。
 *  - 面板真实 DOM 必须挂在顶层窗口（不在子 iframe 内），初始位置已超出 iframe 右边界且完整位于视口内
 *  - 顶层显示「已识别 5 题」；可拖到 iframe 之外的左侧
 *  - 点顶层「粘贴:开」→ worker 写 storage → 顶层按钮变「粘贴:关」再点恢复「粘贴:开」（host→worker cmd + worker→host UI 代理）
 *  - 点顶层 ⊘ 屏蔽：面板卸载，但顶层仍弹「已屏蔽 …」toast（带「撤销」）；点撤销 → 面板重新挂载到顶层、blockedSites 清空
 *  - 顶层无内容脚本时（example.test）：自动回退为子框架本地挂载，功能不丢失
 *  - 回归：顶层 body 被加 transform 且页面大幅滚动后，悬浮窗仍固定在视口内（host 挂在 <html> 而非 <body>）
 *  - 回归：保存的旧 uiPos 是在很高的子 iframe 内拖出的屏幕外坐标；顶层托管挂载后必须重新钳制回视口内 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const edgeCandidates = [
  process.env.EDGE_PATH,
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/microsoft-edge',
  '/usr/bin/microsoft-edge-stable',
].filter(Boolean);
const EDGE = edgeCandidates.find(p => fs.existsSync(p));
if (!EDGE) {
  console.error('SKIP: 未找到 Microsoft Edge，可用环境变量 EDGE_PATH 指定 msedge 可执行文件路径。');
  process.exit(2);
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || '/').split('?')[0]);
  const file = path.join(__dirname, path.basename(urlPath));
  if (!/\.html$/.test(urlPath) || !fs.existsSync(file)) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(fs.readFileSync(file));
});
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
const httpPort = server.address().port;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cq-panel-regression-'));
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

try {
  const portFile = path.join(profile, 'DevToolsActivePort');
  let wsUrl = '';
  for (let i = 0; i < 120 && !wsUrl; i++) {
    await sleep(250);
    try {
      const port = fs.readFileSync(portFile, 'utf8').split(/\r?\n/)[0].trim();
      if (!port) continue;
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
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

  const topExpr = `(() => {
    try { return typeof CQ === 'object' && !!CQ.panelShell && typeof CQ.panelShell.release === 'function' && window.top === window && document.readyState === 'complete'; }
    catch (e) { return false; }
  })()`;
  const childExpr = `(() => {
    try { return typeof CQ === 'object' && typeof CQ.filler === 'object' && typeof CQ.filler.apply === 'function' && window.top !== window && /ue-fill-regression\\.html$/.test(location.pathname); }
    catch (e) { return false; }
  })()`;

  const measureTop = `JSON.stringify((() => {
    const h = document.getElementById('cq-ai-panel-host');
    const fr = document.getElementById('lessonFrame');
    if (!h || !h.shadowRoot) return { has: false, fr: fr ? fr.getBoundingClientRect().toJSON() : null, vw: innerWidth, vh: innerHeight };
    const r = h.getBoundingClientRect(); const f = fr ? fr.getBoundingClientRect() : { left:0, right:0, top:0, bottom:0 };
    const sh = h.shadowRoot;
    const q = sel => { const e = sh.querySelector(sel); return e ? e.textContent : ''; };
    const hit = document.elementFromPoint(Math.min(innerWidth - 2, r.right - 4), r.top + 16);
    return {
      has: true, vw: innerWidth, vh: innerHeight,
      rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height },
      iframe: { left: f.left, right: f.right, top: f.top, bottom: f.bottom },
      outsideIframe: r.right > f.right + 1,
      insideViewport: r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1,
      stats: q('[data-stats]'), status: q('[data-status]'), paste: q('[data-cmd="paste"]'),
      hitIsHost: hit === h,
      hasMaster: !!sh.querySelector('[data-master]'),
      shadowChild: !!document.getElementById('cq-ai-panel-host')
    };
  })())`;

  await send('Page.enable');
  await send('Runtime.enable');

  /* ---------- 场景一：顶层与题目页均注入内容脚本（跨域 iframe） ---------- */
  await send('Page.navigate', { url: `http://mooc1.chaoxing.com:${httpPort}/panel-shell-top.html` });
  const topCtx = await findContext(topExpr);
  const childCtx = await findContext(childExpr);
  if (!topCtx || !childCtx) {
    const info = Array.from(contexts.values()).map(c => ({ id: c.id, origin: c.origin, name: c.name }));
    throw new Error('未找到预期的扩展隔离上下文 top=' + topCtx + ' child=' + childCtx + ' :: ' + JSON.stringify(info).slice(0, 1500));
  }
  ok('顶层 mooc1 与跨域子 iframe mooc2-ans 均注入扩展内容脚本', true);

  const mounted = await waitFor(async () => {
    const v = JSON.parse(await evaluate(measureTop, topCtx));
    return { ok: !!(v.has && /已识别 5 题/.test(v.stats || '')), v };
  }, 15000);
  const m0 = mounted.v || {};
  ok('面板真实 DOM 挂在顶层窗口（顶层存在 #cq-ai-panel-host）', !!m0.has, JSON.stringify(m0).slice(0, 500));
  ok('顶层面板显示子框架识别结果「已识别 5 题」', /已识别 5 题/.test(m0.stats || ''), m0.stats + ' | ' + m0.status);
  const childState = JSON.parse(await evaluate(`JSON.stringify({ hostInChild: !!document.getElementById('cq-ai-panel-host'), mounted: CQ.panel.mounted() })`, childCtx));
  ok('题目子框架内不再生成面板 DOM，且代理处于远程挂载态', childState.hostInChild === false && childState.mounted === true, JSON.stringify(childState));
  ok('顶层初始面板完整位于浏览器视口内且超出 iframe 右边界（不被 iframe 裁剪）',
    m0.outsideIframe === true && m0.insideViewport === true && m0.rect && m0.rect.right > m0.iframe.right,
    JSON.stringify({ rect: m0.rect, iframe: m0.iframe, vw: m0.vw, vh: m0.vh }));
  ok('视口内位于 iframe 右侧的面板位置命中顶层宿主（elementFromPoint）', m0.hitIsHost === true, 'hitIsHost=' + m0.hitIsHost);

  const dragExpr = `JSON.stringify((() => {
    const h = document.getElementById('cq-ai-panel-host');
    const head = h.shadowRoot.querySelector('[data-head]');
    const r0 = h.getBoundingClientRect();
    const ifr = document.getElementById('lessonFrame').getBoundingClientRect();
    const opt = (x, y, type, extra) => Object.assign({ bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 7, button: 0, buttons: type === 'pointerup' ? 0 : 1 }, extra || {});
    head.dispatchEvent(new PointerEvent('pointerdown', opt(r0.left + 80, r0.top + 15, 'pointerdown')));
    head.dispatchEvent(new PointerEvent('pointermove', opt(180, 260, 'pointermove')));
    head.dispatchEvent(new PointerEvent('pointerup', opt(180, 260, 'pointerup')));
    const r1 = h.getBoundingClientRect();
    return { x0: r0.left, y0: r0.top, x1: r1.left, y1: r1.top, iframeLeft: ifr.left };
  })())`;
  const dragOut = JSON.parse(await evaluate(dragExpr, topCtx));
  ok('面板可拖到 iframe 左侧之外（跨出 iframe 自由拖动）', dragOut.x1 < dragOut.iframeLeft && Math.abs(dragOut.x1 - 100) <= 2, JSON.stringify(dragOut));
  await sleep(500);

  /* 顶层点「粘贴:开」→ 子框架 worker 切存储 → 顶层按钮变「粘贴:关」 */
  const clickTopCmd = sel => evaluate(`(() => { const h = document.getElementById('cq-ai-panel-host'); if (!h || !h.shadowRoot) return false; const b = h.shadowRoot.querySelector(${JSON.stringify(sel)}); if (!b) return false; b.click(); return true; })()`, topCtx);
  ok('顶层点击「粘贴」按钮已派发', await clickTopCmd('[data-cmd="paste"]'));
  const pasteOff = await waitFor(async () => {
    const v = JSON.parse(await evaluate(measureTop, topCtx));
    return { ok: v.has && v.paste === '粘贴:关', v };
  }, 8000);
  ok('host→worker 命令生效：worker 关闭粘贴解锁并回推顶层按钮为「粘贴:关」', pasteOff.v && pasteOff.v.paste === '粘贴:关' && /已识别 5 题/.test(pasteOff.v.stats || ''), JSON.stringify(pasteOff.v && { paste: pasteOff.v.paste, stats: pasteOff.v.stats }));
  await clickTopCmd('[data-cmd="paste"]');
  const pasteOn = await waitFor(async () => {
    const v = JSON.parse(await evaluate(measureTop, topCtx));
    return { ok: v.has && v.paste === '粘贴:开', v };
  }, 8000);
  ok('再次点击恢复：「粘贴:开」（命令往返稳定，页面状态未被顶层空扫描覆盖）', pasteOn.v && pasteOn.v.paste === '粘贴:开' && /已识别 5 题/.test(pasteOn.v.stats || ''), JSON.stringify(pasteOn.v && { paste: pasteOn.v.paste, stats: pasteOn.v.stats }));

  /* 顶层点 ⊘ 屏蔽：面板卸载，但顶层弹出带撤销的 toast */
  ok('顶层点击「⊘ 屏蔽本站」按钮已派发', await clickTopCmd('[data-cmd="block"]'));
  const toastStateExpr = `JSON.stringify((() => {
    const hs = document.getElementById('cq-ai-panel-host');
    const shadows = Array.from(document.documentElement.children).filter(e => e.shadowRoot);
    let toast = null;
    for (const e of shadows) { const w = e.shadowRoot.querySelector('.wrap'); if (w) { toast = w; break; } }
    const act = toast ? toast.querySelector('.act') : null;
    return {
      hostGone: !hs,
      toastText: toast ? (toast.querySelector('.msg') || {}).textContent || '' : '',
      actLabel: act ? act.textContent : '',
      actHidden: act ? !!act.hidden : null
    };
  })())`;
  const blocked = await waitFor(async () => {
    const v = JSON.parse(await evaluate(toastStateExpr, topCtx));
    return { ok: v.hostGone && /已屏蔽/.test(v.toastText), v };
  }, 8000);
  const bv = blocked.v || {};
  ok('点屏蔽后面板从顶层卸载（hostGone），仍弹出「已屏蔽 mooc2-ans.chaoxing.com」toast 与「撤销」按钮（destroy 后孤儿 toast）',
    bv.hostGone === true && /已屏蔽 mooc2-ans\.chaoxing\.com/.test(bv.toastText || '') && bv.actLabel === '撤销' && bv.actHidden === false,
    JSON.stringify(bv));

  const undoClicked = await evaluate(`(() => {
    const shadows = Array.from(document.documentElement.children).filter(e => e.shadowRoot);
    for (const e of shadows) {
      const w = e.shadowRoot.querySelector('.wrap');
      const act = w && w.querySelector('.act');
      const msg = w && w.querySelector('.msg');
      if (act && act.textContent === '撤销' && !act.hidden && msg && /已屏蔽/.test(msg.textContent)) { act.click(); return true; }
    }
    return false;
  })()`, topCtx);
  ok('顶层 toast 的「撤销」按钮可点击', undoClicked === true);
  const remounted = await waitFor(async () => {
    const v = JSON.parse(await evaluate(measureTop, topCtx));
    return { ok: !!(v.has && /已识别 5 题/.test(v.stats || '')), v };
  }, 12000);
  ok('点撤销后子框架经 orphan action 重启：面板重新挂载到顶层且恢复「已识别 5 题」', !!(remounted.v && remounted.v.has && /已识别 5 题/.test(remounted.v.stats || '')), JSON.stringify(remounted.v && { has: remounted.v.has, stats: remounted.v.stats, status: remounted.v.status }));
  const cfgAfter = await evaluate(`chrome.storage.local.get('cqConfig').then(d => JSON.stringify({ blocked: ((d.cqConfig || {}).blockedSites || []).length, unlockPaste: (d.cqConfig || {}).unlockPaste !== false }))`, topCtx);
  const cfgA = JSON.parse(cfgAfter || '{}');
  ok('撤销屏蔽已写入 storage（blockedSites 清空；粘贴开关仍为例外默认开启）', cfgA.blocked === 0 && cfgA.unlockPaste === true, cfgAfter);

  /* ---------- 回归：真实学习通页面 body 带 transform 时，fixed 宿主不能被 body 的包含块带走（随页面滚出视口） ---------- */
  const beforeScroll = JSON.parse(await evaluate(measureTop, topCtx));
  const scrollState = JSON.parse(await evaluate(`(() => {
    CQ.panel.toast('滚动视口测试', 'ok');
    document.body.style.minHeight = '4000px';
    document.body.style.transform = 'translateZ(0)';
    document.scrollingElement.scrollTop = 1200;
    return JSON.stringify({ scrollY: window.scrollY, bodyTransform: getComputedStyle(document.body).transform });
  })()`, topCtx));
  await sleep(300);
  const afterScroll = JSON.parse(await evaluate(measureTop, topCtx));
  const toastState = JSON.parse(await evaluate(`(() => {
    const hosts = Array.from(document.documentElement.children).filter(e => e.shadowRoot && e !== document.body);
    let found = null;
    for (const h of hosts) { const w = h.shadowRoot.querySelector('.wrap'); if (w && /滚动视口测试/.test(w.textContent)) { found = h; break; } }
    if (!found) return JSON.stringify({ has: false });
    const r = found.getBoundingClientRect();
    return JSON.stringify({ has: true, rect: { top: r.top, bottom: r.bottom, left: r.left, right: r.right }, vw: innerWidth, vh: innerHeight });
  })()`, topCtx));
  ok('回归：body 带 transform 且页面滚动 1200px 后，顶层宿主仍挂在 <html> 下（不在被 transform 的 body 内）',
    scrollState.scrollY >= 1000 && afterScroll.has === true &&
      await evaluate(`document.getElementById('cq-ai-panel-host').parentElement === document.documentElement`, topCtx) === true,
    JSON.stringify({ scrollState, hostParent: await evaluate(`document.getElementById('cq-ai-panel-host').parentElement.tagName`, topCtx) }));
  ok('回归：body 带 transform + 页面滚动后，fixed 面板位置不变且完整位于视口内（不被页面滚动带走）',
    afterScroll.has === true && beforeScroll.rect &&
      Math.abs(afterScroll.rect.top - beforeScroll.rect.top) <= 1 &&
      Math.abs(afterScroll.rect.left - beforeScroll.rect.left) <= 1 &&
      afterScroll.insideViewport === true && afterScroll.hitIsHost === true,
    JSON.stringify({ before: beforeScroll.rect, after: afterScroll.rect, scrollY: scrollState.scrollY, insideViewport: afterScroll.insideViewport, hitIsHost: afterScroll.hitIsHost }));
  ok('回归：toast 也挂在 <html> 下，body 带 transform + 滚动后仍完整位于视口内',
    toastState.has === true && toastState.rect.top >= -1 && toastState.rect.bottom <= toastState.vh + 1 &&
      toastState.rect.left >= -1 && toastState.rect.right <= toastState.vw + 1,
    JSON.stringify(toastState));

  /* ---------- 场景二：顶层为不匹配的普通网站（无内容脚本）→ 子框架自动回退本地挂载 ---------- */
  contexts = new Map();
  await send('Page.navigate', { url: `http://example.test:${httpPort}/panel-shell-top.html` });
  const fallbackChildCtx = await findContext(childExpr);
  if (!fallbackChildCtx) {
    const info = Array.from(contexts.values()).map(c => ({ id: c.id, origin: c.origin, name: c.name }));
    throw new Error('回退场景未找到子框架扩展上下文: ' + JSON.stringify(info).slice(0, 1200));
  }
  const fb = await waitFor(async () => {
    const v = JSON.parse(await evaluate(`JSON.stringify((() => {
      const h = document.getElementById('cq-ai-panel-host');
      const st = h && h.shadowRoot ? (h.shadowRoot.querySelector('[data-stats]') || {}).textContent || '' : '';
      return { hostInChild: !!h, stats: st, mounted: CQ.panel.mounted() };
    })())`, fallbackChildCtx));
    return { ok: v.hostInChild && /已识别 5 题/.test(v.stats || ''), v };
  }, 12000);
  const topHasHost = await evaluate(`!!document.getElementById('cq-ai-panel-host')`);
  ok('顶层无内容脚本时不报错：自动回退为子框架本地挂载（面板在子 iframe 内，仍显示已识别 5 题）',
    !!(fb.v && fb.v.hostInChild === true && /已识别 5 题/.test(fb.v.stats || '') && fb.v.mounted === true) && topHasHost === false,
    JSON.stringify({ fb: fb.v, topHasHost }));

  /* ---------- 场景三：iframe 很高时拖到屏幕外的旧 uiPos，切到顶层托管后必须重新钳制回顶层视口 ---------- */
  await evaluate(`chrome.storage.local.get('cqConfig').then(d => {
    const c = d.cqConfig || {};
    c.uiPos = { x: 9000, y: 1500 };
    return chrome.storage.local.set({ cqConfig: c });
  }).then(() => true)`, fallbackChildCtx);
  contexts = new Map();
  await send('Page.navigate', { url: `http://mooc1.chaoxing.com:${httpPort}/panel-shell-top.html` });
  const topCtx2 = await findContext(topExpr);
  const childCtx2 = await findContext(childExpr);
  if (!topCtx2 || !childCtx2) throw new Error('旧 uiPos 场景未找到扩展上下文 top=' + topCtx2 + ' child=' + childCtx2);
  const clampedMount = await waitFor(async () => {
    const v = JSON.parse(await evaluate(measureTop, topCtx2));
    return { ok: !!(v.has && /已识别 5 题/.test(v.stats || '')), v };
  }, 15000);
  const cm = clampedMount.v || {};
  const clampedVisible = await evaluate(`(() => { const h = document.getElementById('cq-ai-panel-host'); if (!h) return false; const r = h.getBoundingClientRect(); return document.elementFromPoint(r.left + 12, r.top + 12) === h; })()`, topCtx2);
  ok('回归：保存的 uiPos 远在顶层视口之外时，面板挂载后会被钳制回视口内且可命中（不被旧 iframe 大坐标带出屏幕）',
    cm.has === true && cm.insideViewport === true && clampedVisible === true &&
      cm.rect && cm.rect.left >= -1 && cm.rect.top >= -1 && cm.rect.right <= cm.vw + 1 && cm.rect.bottom <= cm.vh + 1,
    JSON.stringify({ rect: cm.rect, vw: cm.vw, vh: cm.vh, insideViewport: cm.insideViewport, clampedVisible, stats: cm.stats }));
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
console.log('PANEL SHELL REGRESSION ALL PASS');
process.exit(0);
