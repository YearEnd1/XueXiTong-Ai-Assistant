/* 多 iframe 答题区聚合回归测试：node test/multi-frame-regression.mjs
 * 依赖本机 Microsoft Edge（或通过 EDGE_PATH 指定），不访问外网（仅本机 127.0.0.1 静态页 + mock LLM API）。
 * 场景：顶层 mooc1.chaoxing.com 页面内嵌 3 个 mooc2-ans.chaoxing.com 子 iframe，每区 5 道填空题（共 15 题），顶层本身无题。
 *  - 顶层悬浮窗汇总显示「已识别 15 题」，子框架内不生成面板 DOM
 *  - 点顶层「AI 答题」→ worker 调用 mock LLM（1 个请求含 15 题）→ 预览 15 行
 *  - 点顶层「应用」→ 后台把全局答案按 frameId 分发回 3 个子框架回填；每区 5 个答案分别正确（UE API + 兜底各路径）
 *  - 点顶层「清空」→ 3 个子框架的 15 个填空全部清空
 *  - 顶层屏蔽 → 面板卸载；点「撤销」→ 重新聚合显示 15 题（decidePanel 而非直接挂空面板） */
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

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const mockAsks = [];
const server = http.createServer((req, res) => {
  const u = new URL(req.url || '/', 'http://127.0.0.1');
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
  if (req.method === 'POST' && u.pathname === '/v1/chat/completions') {
    let raw = '';
    req.on('data', d => { raw += d; });
    req.on('end', () => {
      try {
        const body = JSON.parse(raw);
        const msgs = body.messages || [];
        let user = msgs[msgs.length - 1] && msgs[msgs.length - 1].content;
        if (Array.isArray(user)) user = user.filter(x => x && x.type === 'text').map(x => x.text || '').join('\n');
        user = String(user || '');
        const start = user.indexOf('[');
        if (start < 0) throw new Error('user prompt 中没有 JSON 数组');
        const qs = JSON.parse(user.slice(start));
        if (!Array.isArray(qs)) throw new Error('题目不是数组');
        mockAsks.push({ model: body.model, qcount: qs.length, indices: qs.map(q => q.index), stream: !!body.stream });
        const answers = qs.map(q => ({
          index: q.index,
          answer: (q.options && q.options.length) ? [q.options[0].key] : ['自动答案' + q.index],
          confidence: 0.93,
          reason: 'mock 自动答案 ' + q.index,
        }));
        const content = JSON.stringify(answers);
        const out = JSON.stringify({ choices: [{ finish_reason: 'stop', message: { role: 'assistant', content } }] });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...cors });
        res.end(out);
      } catch (e) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8', ...cors });
        res.end(JSON.stringify({ error: { message: String((e && e.message) || e) } }));
      }
    });
    return;
  }
  const urlPath = decodeURIComponent(u.pathname);
  const file = path.join(__dirname, path.basename(urlPath));
  if (!/\.html$/.test(urlPath) || !fs.existsSync(file)) { res.writeHead(404, cors); res.end('not found'); return; }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', ...cors });
  res.end(fs.readFileSync(file));
});
await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
const httpPort = server.address().port;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'cq-multiframe-regression-'));
const proc = spawn(EDGE, [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
  '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--window-size=1500,1100',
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
  const contexts = new Map();
  const browserLogs = [];
  ws.onmessage = ev => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    else if (m.method === 'Runtime.executionContextCreated') contexts.set(m.params.context.id, m.params.context);
    else if (m.method === 'Runtime.executionContextDestroyed') contexts.delete(m.params.executionContextId);
    else if (m.method === 'Runtime.executionContextsCleared') contexts.clear();
    else if (m.method === 'Runtime.exceptionThrown') browserLogs.push('exception: ' + JSON.stringify(m.params.exceptionDetails).slice(0, 500));
    else if (m.method === 'Runtime.consoleAPICalled') browserLogs.push('console.' + m.params.type + ': ' + (m.params.args || []).map(a => a.value || a.description || '').join(' ').slice(0, 500));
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

  await send('Page.enable');
  await send('Runtime.enable');

  const topExpr = `(() => {
    try { return typeof CQ === 'object' && !!CQ.panelShell && typeof CQ.panelShell.release === 'function' && window.top === window && document.readyState === 'complete'; }
    catch (e) { return false; }
  })()`;
  const childExpr = `(() => {
    try { return typeof CQ === 'object' && typeof CQ.filler === 'object' && typeof CQ.filler.apply === 'function' && window.top !== window && /ue-fill-regression\\.html$/.test(location.pathname); }
    catch (e) { return false; }
  })()`;

  const listChildContexts = async () => {
    const out = [];
    for (const c of Array.from(contexts.values())) {
      try {
        if (!(await evaluate(childExpr, c.id))) continue;
        const info = JSON.parse(await evaluate(`JSON.stringify({ search: location.search, href: location.href })`, c.id));
        const m = String(info.search || '').match(/[?&]p=(\d+)/);
        if (!m) continue;
        out.push({ id: c.id, p: Number(m[1]), href: info.href });
      } catch { /* 上下文正在销毁 */ }
    }
    return out.sort((a, b) => a.p - b.p);
  };

  await send('Page.navigate', { url: `http://mooc1.chaoxing.com:${httpPort}/multi-frame-top.html` });

  let topCtx = null;
  let children = [];
  for (let i = 0; i < 120; i++) {
    if (!topCtx) {
      for (const c of Array.from(contexts.values())) {
        try { if (await evaluate(topExpr, c.id)) { topCtx = c.id; break; } } catch { /* ignore */ }
      }
    }
    children = await listChildContexts();
    if (topCtx && children.length >= 3) break;
    await sleep(250);
  }
  if (!topCtx || children.length < 3) {
    const info = Array.from(contexts.values()).map(c => ({ id: c.id, origin: c.origin, name: c.name }));
    throw new Error('未找到预期的扩展隔离上下文 top=' + topCtx + ' children=' + children.length + ' :: ' + JSON.stringify(info).slice(0, 1500));
  }
  ok('顶层 mooc1 与 3 个跨域子 iframe mooc2-ans 均注入扩展内容脚本', true);

  const measureTop = `JSON.stringify((() => {
    const h = document.getElementById('cq-ai-panel-host');
    if (!h || !h.shadowRoot) return { has: false };
    const sh = h.shadowRoot;
    const q = sel => { const e = sh.querySelector(sel); return e ? e.textContent : ''; };
    const r = h.getBoundingClientRect();
    return {
      has: true, stats: q('[data-stats]'), status: q('[data-status]'), foot: q('[data-foot]'),
      rows: sh.querySelectorAll('[data-row-idx]').length,
      results: q('[data-results]').slice(0, 160),
      toastLog: Array.isArray(window.__toastLog) ? window.__toastLog.slice(-8) : [],
      rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom }, vw: innerWidth, vh: innerHeight
    };
  })())`;
  const measureChild = `JSON.stringify((() => {
    const tas = Array.from(document.querySelectorAll('textarea[name^="answerEditor"]'));
    return {
      host: !!document.getElementById('cq-ai-panel-host'),
      values: tas.map(t => ({ id: t.id, value: t.value })),
      visible: Array.from(document.querySelectorAll('.edui-editor iframe')).map(f => { try { return (f.contentDocument.body.textContent || '').trim(); } catch (e) { return ''; } })
    };
  })())`;

  const mounted = await waitFor(async () => {
    const v = JSON.parse(await evaluate(measureTop, topCtx));
    return { ok: !!(v.has && /已识别 15 题/.test(v.stats || '')), v };
  }, 20000);
  const m0 = mounted.v || {};
  ok('多 iframe 聚合：顶层悬浮窗汇总显示「已识别 15 题」（修复只能识别前 5 题）', /已识别 15 题/.test(m0.stats || '') && /填空题\s*15/.test(m0.stats || ''), m0.stats + ' | ' + m0.status);
  ok('聚合面板真实 DOM 挂在顶层窗口且完整位于视口内', m0.has === true && m0.rect && m0.rect.left >= 0 && m0.rect.top >= 0 && m0.rect.right <= m0.vw + 1 && m0.rect.bottom <= m0.vh + 1, JSON.stringify({ rect: m0.rect, vw: m0.vw, vh: m0.vh }));
  const hostStates = [];
  for (const c of children) hostStates.push({ p: c.p, ...JSON.parse(await evaluate(`JSON.stringify({ host: !!document.getElementById('cq-ai-panel-host'), statsInDoc: document.body ? document.body.innerText.includes('已识别 15 题') : false })`, c.id)) });
  ok('3 个子框架均不生成面板 DOM（面板只在顶层）', hostStates.length === 3 && hostStates.every(h => h.host === false && h.statsInDoc === false), JSON.stringify(hostStates));

  const cfg = {
    provider: 'openai', baseUrl: `http://mooc1.chaoxing.com:${httpPort}/v1`, apiKey: 'sk-mock-test', model: 'mock-model',
    temperature: 0.2, maxTokens: 2048, timeoutMs: 30000, batchSize: 20, previewFirst: true,
    enableCache: false, verifyAnswers: false, includeImages: false, minConfidence: 0,
    unlockPaste: true, smartShow: true, masterEnabled: true, blockedSites: [], autoAnswer: false, autoNext: false, autoSubmit: false,
  };
  await evaluate(`(async () => { await chrome.storage.local.set({ cqConfig: ${JSON.stringify(cfg)} }); return true; })()`, topCtx);
  await sleep(900);
  // 记录顶层 toast 文本（失败提示 2.6s 后消失，普通轮询可能错过）；纯测试观测代码，不影响扩展逻辑。
  await evaluate(`(() => {
    window.__toastLog = [];
    setInterval(() => {
      for (const e of Array.from(document.documentElement.children)) {
        const w = e.shadowRoot && e.shadowRoot.querySelector('.wrap');
        if (!w) continue;
        const t = (w.querySelector('.msg') || {}).textContent || '';
        if (t && window.__toastLog[window.__toastLog.length - 1] !== t) window.__toastLog.push(t);
      }
    }, 80);
    return true;
  })()`, topCtx);

  const clickTopCmd = sel => evaluate(`(() => {
    const h = document.getElementById('cq-ai-panel-host');
    if (!h || !h.shadowRoot) return false;
    const b = h.shadowRoot.querySelector(${JSON.stringify(sel)});
    if (!b) return false;
    b.click();
    return true;
  })()`, topCtx);

  ok('顶层点击「AI 答题」已派发', await clickTopCmd('[data-cmd="answer"]'));
  const preview = await waitFor(async () => {
    const v = JSON.parse(await evaluate(measureTop, topCtx));
    return { ok: !!(v.has && /已生成 15\/15 题答案/.test(v.status || '') && v.rows === 15), v };
  }, 25000);
  const pv = preview.v || {};
  ok('AI 答题走聚合题单：mock 模型只收到 1 个请求且含 1–15 全部 15 题', mockAsks.length === 1 && mockAsks[0].qcount === 15 && mockAsks[0].indices.join(',') === Array.from({ length: 15 }, (_, i) => i + 1).join(','), JSON.stringify(mockAsks).slice(0, 400));
  ok('预览生成 15/15 题答案，顶层结果列表显示 15 行', /已生成 15\/15 题答案/.test(pv.status || '') && pv.rows === 15, JSON.stringify({ status: pv.status, rows: pv.rows, results: pv.results, toastLog: pv.toastLog, browserLogs }).slice(0, 1800));

  ok('顶层点击「应用」已派发', await clickTopCmd('[data-cmd="apply"]'));
  const filled = await waitFor(async () => {
    const states = [];
    for (const c of children) states.push({ p: c.p, ...JSON.parse(await evaluate(measureChild, c.id)) });
    const total = states.reduce((s, st) => s + st.values.filter(v => /^自动答案\d+$/.test(v.value)).length, 0);
    return { ok: total === 15, total, states };
  }, 25000);
  const stAll = filled.states || [];
  const expectFor = p => Array.from({ length: 5 }, (_, i) => '自动答案' + ((p - 1) * 5 + i + 1));
  const mapOk = stAll.length === 3 && stAll.every(st => st.values.length === 5 && st.values.map(v => v.value).join('|') === expectFor(st.p).join('|'));
  ok('「应用」把 15 个答案按子框架分发回填：3 区各 5 题且全局题号与本地答案对应正确（UE API + iframe 兜底）', mapOk, JSON.stringify(stAll.map(st => ({ p: st.p, vals: st.values.map(v => v.value), visible: st.visible }))).slice(0, 1200));
  const afterApply = JSON.parse(await evaluate(measureTop, topCtx));
  ok('应用后顶层结果仍保留全部 15 行（聚合器 state.map 未被顶层本地小图覆盖）', afterApply.rows === 15 && /已填写 15 题/.test(afterApply.status || ''), JSON.stringify({ rows: afterApply.rows, status: afterApply.status }).slice(0, 300));

  ok('顶层点击「清空」已派发', await clickTopCmd('[data-cmd="clear"]'));
  const cleared = await waitFor(async () => {
    const states = [];
    for (const c of children) states.push({ p: c.p, ...JSON.parse(await evaluate(measureChild, c.id)) });
    const nonEmpty = states.reduce((s, st) => s + st.values.filter(v => String(v.value || '') !== '').length, 0);
    return { ok: nonEmpty === 0, nonEmpty, states };
  }, 15000);
  const topAfterClear = JSON.parse(await evaluate(measureTop, topCtx));
  ok('「清空」清掉 3 个子框架全部 15 个填空，顶层结果区回到空状态', cleared.nonEmpty === 0 && topAfterClear.rows === 0 && /已清空答案/.test(topAfterClear.status || ''), JSON.stringify({ nonEmpty: cleared.nonEmpty, rows: topAfterClear.rows, status: topAfterClear.status }).slice(0, 300));

  /* 屏蔽 → 撤销：撤销后应经 decidePanel 重新聚合，而不是直接挂一个本地空面板/旧子框架面板 */
  ok('顶层点击「⊘ 屏蔽本站」已派发', await clickTopCmd('[data-cmd="block"]'));
  const toastExpr = `JSON.stringify((() => {
    const hs = document.getElementById('cq-ai-panel-host');
    const shadows = Array.from(document.documentElement.children).filter(e => e.shadowRoot);
    let toast = null;
    for (const e of shadows) { const w = e.shadowRoot.querySelector('.wrap'); if (w) { toast = w; break; } }
    const act = toast ? toast.querySelector('.act') : null;
    return { hostGone: !hs, toastText: toast ? (toast.querySelector('.msg') || {}).textContent || '' : '', actLabel: act ? act.textContent : '', actHidden: act ? !!act.hidden : null };
  })())`;
  const blocked = await waitFor(async () => {
    const v = JSON.parse(await evaluate(toastExpr, topCtx));
    return { ok: v.hostGone && /已屏蔽/.test(v.toastText), v };
  }, 8000);
  const bv = blocked.v || {};
  ok('多 iframe 下点屏蔽：面板从顶层卸载并弹出可撤销 toast', bv.hostGone === true && /已屏蔽 mooc1\.chaoxing\.com/.test(bv.toastText || '') && bv.actLabel === '撤销' && bv.actHidden === false, JSON.stringify(bv));
  const undoClicked = await evaluate(`(() => { const shadows = Array.from(document.documentElement.children).filter(e => e.shadowRoot); for (const e of shadows) { const b = e.shadowRoot.querySelector('.wrap .act'); if (b) { b.click(); return true; } } return false; })()`, topCtx);
  ok('点击 toast 中的「撤销」已派发', undoClicked === true);
  const restored = await waitFor(async () => {
    const v = JSON.parse(await evaluate(measureTop, topCtx));
    return { ok: !!(v.has && /已识别 15 题/.test(v.stats || '')), v };
  }, 15000);
  const rv = restored.v || {};
  const blockedNow = await evaluate(`(async () => { const c = await chrome.storage.local.get('cqConfig'); return JSON.stringify((c.cqConfig && c.cqConfig.blockedSites) || []); })()`, topCtx);
  ok('撤销屏蔽后经 decidePanel 重新聚合并显示「已识别 15 题」，blockedSites 已清空', /已识别 15 题/.test(rv.stats || '') && JSON.parse(blockedNow || '[]').length === 0, JSON.stringify({ stats: rv.stats, status: rv.status, blocked: blockedNow }).slice(0, 400));
} finally {
  try { if (ws) ws.close(); } catch { /* ignore */ }
  try { proc.kill(); } catch { /* ignore */ }
  try { if (proc.pid) spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { /* ignore */ }
  try { server.close(); } catch { /* ignore */ }
  await sleep(400);
  try { fs.rmSync(profile, { recursive: true, force: true }); } catch { /* Windows 文件占用时忽略 */ }
}

console.log(failed ? `\n${failed} FAILED` : '\nMULTI-FRAME REGRESSION ALL PASS');
process.exit(failed ? 1 : 0);
