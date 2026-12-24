/* 纯逻辑冒烟测试（不依赖浏览器/DOM）：node test/smoke.mjs
 * 覆盖：JSON 容错解析、答案载荷解析、配置归一化、字符串答案拆分 */
import '../src/common/constants.js';
import '../src/common/util.js';
import '../src/common/store.js';
import { parseAnswerPayload, compareAnswer, probeModels } from '../src/background/adapters.js';

const CQ = globalThis.CQ;
let failed = 0;
const ok = (name, cond, extra) => {
  if (cond) console.log('PASS ' + name);
  else { failed++; console.log('FAIL ' + name + (extra ? ' -> ' + extra : '')); }
};

// 1. 代码块围栏 JSON
const r1 = parseAnswerPayload('```json\n[{"index":1,"answer":["B"],"confidence":0.9,"reason":"首都"}]\n```');
ok('parse: fenced json', r1.ok && r1.map.get(1).answer[0] === 'B' && r1.map.get(1).confidence === 0.9);

// 2. 前缀废话 + 尾注
const r2 = parseAnswerPayload('好的，答案如下：\n[{"index":2,"answer":"A、C","confidence":0.8}]\n希望有帮助');
ok('parse: noisy json + string answer split', r2.ok && r2.map.get(2).answer.join(',') === 'A,C');

// 3. 非法输出
const r3 = parseAnswerPayload('这是分析，不是 JSON');
ok('parse: invalid rejected', !r3.ok && r3.error.includes('JSON'));

// 4. {answers:[...]} 包装
const r4 = parseAnswerPayload('{"answers":[{"index":1,"answer":["对"]}]}');
ok('parse: wrapped .answers', r4.ok && r4.map.get(1).answer[0] === '对');

// 5. 配置归一化边界
const cfg = CQ.store.normalize({ batchSize: 999, timeoutMs: 100, temperature: 9, maxTokens: 1, baseUrl: 'https://x.test/v1///' });
ok('normalize: clamps', cfg.batchSize === 20 && cfg.timeoutMs === 5000 && cfg.temperature === 2 && cfg.maxTokens === 128 && cfg.baseUrl === 'https://x.test/v1');

// 6. 稳定缓存键
const k1 = CQ.store.cacheKeyOf({ type: 'single', stem: '1+1=?', options: [{ key: 'A', label: '2' }] });
const k2 = CQ.store.cacheKeyOf({ type: 'single', stem: '1+1=?', options: [{ key: 'A', label: '2' }] });
ok('cacheKey: stable', k1 === k2 && /^[0-9a-z]+$/.test(k1), k1);

// 7. 判断题正反类匹配（与 filler.js 相同逻辑的独立复刻验证）
const pos = new Set(['对', '正确', '是', 'T', 'TRUE', '\u221A', 'Y', 'YES']);
const neg = new Set(['错', '错误', '否', 'F', 'FALSE', '\u00D7', 'X', 'N', 'NO']);
const isPos = l => pos.has(l.toUpperCase()) || /^(对|正确|是|\u221A)/.test(l);
const isNeg = l => neg.has(l.toUpperCase()) || /^(错|错误|否|\u00D7)/.test(l);
ok('judge: 对->pos only', isPos('对') && !isNeg('对'));
ok('judge: 错->neg only', !isPos('错') && isNeg('错'));
ok('judge: sym variants', isPos('\u221A') && isNeg('\u00D7') && !/^(错|错误|否|\u00D7)/.test('对'));

// 8. 学习通常见域名识别
ok('host: chaoxing', CQ.HOST_RE.test('mooc1.chaoxing.com'));
ok('host: xueyinonline', CQ.HOST_RE.test('www.xueyinonline.com'));
ok('host: reject others', !CQ.HOST_RE.test('example.com'));

// 9. 免密网关预设存在且 provider 正确
const freeLane = CQ.MODEL_PRESETS.filter(p => p.provider === 'zen' || p.provider === 'kilo');
ok('presets: zen/kilo free gateways', freeLane.length >= 9
  && CQ.MODEL_PRESETS.some(p => p.name === 'zen-big-pickle')
  && CQ.MODEL_PRESETS.some(p => p.name === 'zen-space-bunny-free')
  && CQ.MODEL_PRESETS.some(p => p.name === 'kilo-auto-free')
  && CQ.MODEL_PRESETS.filter(p => p.provider === 'zen').every(p => String(p.baseUrl) === 'https://opencode.ai/zen/v1'));
const wbPresets = CQ.MODEL_PRESETS.filter(p => p.provider === 'workbuddy');
ok('presets: workbuddy lane', wbPresets.length >= 6
  && CQ.MODEL_PRESETS.some(p => p.name === 'wb-cn-deepseek-v4.1-flash')
  && CQ.MODEL_PRESETS.some(p => p.name === 'wb-global-kimi-k3')
  && wbPresets.filter(p => String(p.baseUrl) === 'https://copilot.tencent.com').length >= 5
  && wbPresets.some(p => String(p.baseUrl) === 'https://www.workbuddy.ai'));

const qwenPresets = CQ.MODEL_PRESETS.filter(p => p.provider === 'openai' && /dashscope/.test(String(p.baseUrl)));
ok('presets: qwen lane', qwenPresets.length >= 7
  && CQ.MODEL_PRESETS.some(p => p.name === 'qwen3.5-plus')
  && CQ.MODEL_PRESETS.some(p => p.name === 'qwen3-vl-plus')
  && qwenPresets.every(p => String(p.baseUrl) === 'https://dashscope.aliyuncs.com/compatible-mode/v1'));

// 10. 答案检测比较器
ok('compareAnswer: choice order-insensitive', compareAnswer(['A', 'C'], ['c', 'a']) === true);
ok('compareAnswer: differ', compareAnswer(['A'], ['B']) === false);
ok('compareAnswer: fullwidth unified', compareAnswer(['Ａ'], ['A']) === true);
ok('compareAnswer: empty never equal', compareAnswer([], []) === false && compareAnswer([''], ['']) === false);
// 11. 新配置项与填空规则
ok('config: verifyAnswers default off', CQ.DEFAULT_CONFIG.verifyAnswers === false);
ok('config: autoNext default off', CQ.DEFAULT_CONFIG.autoNext === false);
ok('config: masterEnabled default on', CQ.DEFAULT_CONFIG.masterEnabled === true);
ok('prompt: fill blanks count rule', CQ.PROMPT.system.includes('blanks 字段一致'));

ok('msg: 悬浮窗仲裁消息', CQ.MSG.PANEL_DECIDE === 'cq:panel-decide');
ok('parse: truncated array repaired', (() => {
  const r = parseAnswerPayload('[{"index":1,"answer":["A"],"confidence":0.9},{"index":2,"answ');
  return r.ok && r.map.get(1).answer[0] === 'A';
})());
ok('parse: numeric-key object mapping', (() => {
  const r = parseAnswerPayload('{"1":"A","2":{"answer":["B"]}}');
  return r.ok && r.map.get(1).answer[0] === 'A' && r.map.get(2).answer[0] === 'B';
})());
// 12. v1.4.0 配置项：智能显示 / 站点屏蔽 / 探测模型清单
{
  const c = CQ.store.normalize({
    smartShow: false, blockHint: false,
    blockedSites: ['WWW.Mooc1.Chaoxing.com', ' mooc1.chaoxing.com ', 'https://www.Example.edu.cn:8080/video-page.html?x=1', 'bad host!', '', null],
    modelList: ['gpt-4o', ' gpt-4o ', 'claude-sonnet-4-6', '', 42]
  });
  ok('config: smartShow/blockHint default on', CQ.DEFAULT_CONFIG.smartShow === true && CQ.DEFAULT_CONFIG.blockHint === true);
  ok('normalize: smartShow/blockHint false preserved', c.smartShow === false && c.blockHint === false);
  ok('normalize: blockedSites -> hostnames (scheme/port/path/www stripped, deduped)',
    JSON.stringify(c.blockedSites) === JSON.stringify(['mooc1.chaoxing.com', 'example.edu.cn']), JSON.stringify(c.blockedSites));
  ok('normalize: modelList trimmed & deduped & stringified',
    JSON.stringify(c.modelList) === JSON.stringify(['gpt-4o', 'claude-sonnet-4-6', '42']), JSON.stringify(c.modelList));
  const d = CQ.store.normalize(null);
  ok('normalize: blockedSites/modelList default empty arrays', Array.isArray(d.blockedSites) && d.blockedSites.length === 0 && Array.isArray(d.modelList) && d.modelList.length === 0);
  const n = CQ.store.normalize({ blockedSites: 'not-an-array', modelList: { a: 1 } });
  ok('normalize: non-array blockedSites/modelList fall back to []', Array.isArray(n.blockedSites) && n.blockedSites.length === 0 && Array.isArray(n.modelList) && n.modelList.length === 0);
  ok('msg: 模型探测消息', CQ.MSG.PROBE_MODELS === 'cq:probe-models');
}

// 13. 模型探测 probeModels（mock fetch，不联网）
{
  const calls = [];
  const realFetch = globalThis.fetch;
  const jsonResp = (obj) => ({ ok: true, status: 200, text: async () => JSON.stringify(obj) });
  try {
    globalThis.fetch = async (url, init) => { calls.push({ url: String(url), headers: init.headers }); return jsonResp({ data: [{ id: 'm-free', free: true }, { id: 'm-paid' }, { name: 'name-only' }, {}] }); };
    const pa = await probeModels({ provider: 'anthropic', baseUrl: 'https://api.anthropic.com', apiKey: 'sk-ant', extraHeaders: '' });
    const ca = calls[calls.length - 1];
    ok('probe: anthropic url + headers', ca.url === 'https://api.anthropic.com/v1/models' && ca.headers['x-api-key'] === 'sk-ant'
      && ca.headers['anthropic-version'] === '2023-06-01' && ca.headers['anthropic-dangerous-direct-browser-access'] === 'true'
      && !ca.headers.Authorization && !ca.headers['x-opencode-client'], JSON.stringify(ca));
    ok('probe: parse models & free flags', pa.ok && JSON.stringify(pa.models) === JSON.stringify(['m-free', 'm-paid', 'name-only'])
      && JSON.stringify(pa.free) === JSON.stringify(['m-free']), JSON.stringify(pa));
    const po = await probeModels({ provider: 'openai', baseUrl: 'https://gw.example.com', apiKey: 'sk-x', extraHeaders: '' });
    const co = calls[calls.length - 1];
    ok('probe: openai gateway auto-appends /v1/models + Bearer', po.ok && co.url === 'https://gw.example.com/v1/models' && co.headers.Authorization === 'Bearer sk-x', JSON.stringify(co));
    await probeModels({ provider: 'openai', baseUrl: 'https://gw.example.com/v1', extraHeaders: 'X-Custom: 1' });
    const ce = calls[calls.length - 1];
    ok('probe: existing /v1 not doubled, extra headers merged, no key -> no Authorization', ce.url === 'https://gw.example.com/v1/models' && ce.headers['X-Custom'] === '1' && !ce.headers.Authorization, JSON.stringify(ce));
    globalThis.fetch = async (url, init) => { calls.push({ url: String(url), headers: init.headers }); return jsonResp([{ id: 'z1' }, { id: 'z2' }]); };
    const pz = await probeModels({ provider: 'zen', baseUrl: '', extraHeaders: '' });
    const cz = calls[calls.length - 1];
    ok('probe: zen free lane uses public bearer + fingerprint headers, parses array', pz.ok && cz.url === 'https://opencode.ai/zen/v1/models'
      && cz.headers.Authorization === 'Bearer public' && cz.headers['User-Agent'] === 'opencode/1.18.31' && cz.headers['x-opencode-client'] === 'desktop'
      && JSON.stringify(pz.models) === JSON.stringify(['z1', 'z2']), JSON.stringify({ cz, pz }));
    const pe = await probeModels({ provider: 'openai', baseUrl: '' });
    ok('probe: missing baseUrl -> error', pe.ok === false && /Base URL|API 地址/.test(pe.error), JSON.stringify(pe));
    globalThis.fetch = async () => ({ ok: false, status: 401, text: async () => '{"error":"bad key"}' });
    const pf = await probeModels({ provider: 'openai', baseUrl: 'https://gw.example.com/v1' });
    ok('probe: HTTP error surfaced with status', pf.ok === false && /HTTP 401/.test(pf.error), JSON.stringify(pf));
    globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => '<html>not json</html>' });
    const ph = await probeModels({ provider: 'openai', baseUrl: 'https://gw.example.com/v1' });
    ok('probe: non-JSON body -> clear error', ph.ok === false && /不是 JSON/.test(ph.error), JSON.stringify(ph));
    globalThis.fetch = async () => { throw new Error('network down'); };
    const pn = await probeModels({ provider: 'openai', baseUrl: 'https://gw.example.com/v1' });
    ok('probe: network error surfaced', pn.ok === false && /请求失败/.test(pn.error) && /network down/.test(pn.error), JSON.stringify(pn));
    const pw = await probeModels({ provider: 'workbuddy' });
    ok('probe: workbuddy built-in list (no network)', pw.ok && pw.models.length >= 6 && pw.models.includes('wb-cn-deepseek-v4.1-flash'), JSON.stringify(pw));
  } finally { globalThis.fetch = realFetch; }
}

// 14. v1.4.5：粘贴解锁配置 + 重试提示词
{
  ok('version: 1.4.6', CQ.VERSION === '1.4.6');
  ok('config: unlockPaste default on', CQ.DEFAULT_CONFIG.unlockPaste === true);
  ok('normalize: unlockPaste false preserved', CQ.store.normalize({ unlockPaste: false }).unlockPaste === false);
  ok('normalize: unlockPaste default on when omitted', CQ.store.normalize({ unlockPaste: undefined }).unlockPaste === true);
  ok('prompt: retryBest asks for the most likely answer', typeof CQ.PROMPT.retryBest === 'string' && CQ.PROMPT.retryBest.includes('最可能的答案') && CQ.PROMPT.retryBest.includes('重试'));
}
console.log(failed ? `SMOKE FAILED: ${failed}` : 'SMOKE ALL PASS');
process.exit(failed ? 1 : 0);
