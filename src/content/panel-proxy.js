/* 学习通 AI 自动答题助手  跨框架悬浮窗代理
 * 章节测验等页面把题目放在子 iframe 中，而 position:fixed 的面板会被 iframe 视口裁剪。
 * 这里让顶层 frame 渲染真实面板、题目所在子 frame 只发指令/接收 UI 更新；
 * 跨框架消息全部经 chrome.runtime 由后台 service worker 定向中继，不经过页面 window.postMessage。 */
(function (root) {
  'use strict';
  const CQ = root.CQ;
  if (!CQ || !CQ.panel) return;
  const real = CQ.panel;
  const RELAY = 'CQ_PANEL_RELAY', HOST = 'CQ_PANEL_HOST', WORKER = 'CQ_PANEL_WORKER';
  const isTop = root.top === root;

  function fire(payload) {
    try {
      const p = chrome.runtime.sendMessage(payload);
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (e) { /* extension context invalidated */ }
  }

  /* ============ 顶层 frame：真实面板宿主，只负责渲染与把用户操作转发给题目 frame ============ */
  if (isTop) {
    const host = { active: null, last: null };

    function sendToWorker(client, kind, extra) {
      fire(Object.assign({ type: RELAY, to: 'worker', from: client.clientId, targetFrameId: client.frameId, kind }, extra || {}));
    }

    function hostToast(client, text, tone, act) {
      let action = null;
      if (act && act.label) {
        action = { label: act.label, fn: () => sendToWorker(client, 'action', { actionId: act.actionId }) };
      }
      real.toast(text, tone, action);
    }

    function handleCall(msg, client) {
      const args = Array.isArray(msg.args) ? msg.args : [];
      try {
        switch (msg.method) {
          case 'setStatus': real.setStatus(args[0], args[1]); break;
          case 'setStats': real.setStats(args[0]); break;
          case 'setFoot': real.setFoot(args[0]); break;
          case 'setBusy': real.setBusy(!!args[0]); break;
          case 'showResults': real.showResults(args[0], args[1]); break;
          case 'setPasteUnlocked': real.setPasteUnlocked(!!args[0]); break;
          case 'toast': hostToast(client, args[0], args[1], args[2]); break;
          default: return { ok: false, error: 'unknown method ' + msg.method };
        }
        return { ok: true };
      } catch (e) {
        return { ok: false, error: String((e && e.message) || e) };
      }
    }

    function teardownHost() {
      real.setCommandRouter(null);
      real.onConfig = null;
      real.onClose = null;
      try { real.destroy(); } catch (e) { /* ignore */ }
    }

    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (!msg || msg.type !== HOST) return;
      if (msg.kind === 'mount') {
        if (!msg.from) { sendResponse({ ok: false }); return; }
        const client = { clientId: msg.from, frameId: msg.fromFrameId };
        if (!host.active || host.active.clientId !== client.clientId) {
          host.active = client;
          host.last = null;
          real.setCommandRouter((cmd, args) => {
            const a = host.active;
            if (a) sendToWorker(a, 'cmd', { cmd, args: args || [] });
          });
          real.onConfig = null;
          real.onClose = () => {
            const a = host.active;
            host.active = null;
            real.setCommandRouter(null);
            real.onClose = null;
            real.onConfig = null;
            if (a) sendToWorker(a, 'event', { name: 'close' });
          };
        }
        try {
          real.mount({ cfg: msg.cfg });
          sendResponse({ ok: true });
        } catch (e) {
          sendResponse({ ok: false, error: String((e && e.message) || e) });
        }
        return;
      }
      if (msg.kind === 'destroy') {
        if (host.active && host.active.clientId === msg.from) {
          const old = host.active;
          host.active = null;
          host.last = { clientId: old.clientId, frameId: old.frameId, at: Date.now() };
          teardownHost();
        }
        sendResponse({ ok: true });
        return;
      }
      if (host.active && host.active.clientId === msg.from) {
        if (msg.kind === 'call') { sendResponse(handleCall(msg, host.active)); return; }
        sendResponse({ ok: true });
        return;
      }
      // blockSite 等场景会先销毁面板再弹「撤销」toast，允许刚卸载的 worker 在短时间内继续弹提示
      if (msg.kind === 'call' && msg.method === 'toast' && !host.active && host.last &&
          host.last.clientId === msg.from && Date.now() - host.last.at < 30000) {
        const args = Array.isArray(msg.args) ? msg.args : [];
        hostToast(host.last, args[0], args[1], args[2]);
        sendResponse({ ok: true });
        return;
      }
      sendResponse({ ok: false, ignored: true });
    });

    // 顶层自身的 main.js 需要把面板挂到本窗口时调用：清理远程代理占用的旧宿主，随后它用真实 CQ.panel 重新挂载
    CQ.panelShell = {
      release: function (destroy) {
        const hadRemote = !!host.active;
        const old = host.active;
        if (hadRemote) {
          // 通知原 worker：宿主已被顶层接管销毁，代理状态必须复位，之后收到 mount 才能重新挂载
          sendToWorker(old, 'event', { name: 'lost' });
        }
        host.active = null;
        host.last = null;
        real.setCommandRouter(null);
        real.onConfig = null;
        real.onClose = null;
        if (destroy && hadRemote) {
          try { real.destroy(); } catch (e) { /* ignore */ }
        }
      }
    };
    return;
  }

  /* ============ 题目所在子 frame：CQ.panel 的远程代理 ============ */
  const proxy = {};
  const handlers = new Map();
  const actions = new Map();
  let clientId = '';
  let seq = 0;
  let mode = 'idle'; // idle | pending | remote | local
  let hadRemote = false;
  let queue = [];
  let timer = null;

  function makeClientId() {
    return 'cqw-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }

  function sendCall(method, args) {
    fire({ type: RELAY, to: 'host', from: clientId, kind: 'call', method, args: args || [] });
  }

  function applyLocal(method, args, localAction) {
    switch (method) {
      case 'setStatus': real.setStatus(args[0], args[1]); break;
      case 'setStats': real.setStats(args[0]); break;
      case 'setFoot': real.setFoot(args[0]); break;
      case 'setBusy': real.setBusy(!!args[0]); break;
      case 'showResults': real.showResults(args[0], args[1]); break;
      case 'setPasteUnlocked': real.setPasteUnlocked(!!args[0]); break;
      case 'toast': real.toast(args[0], args[1], localAction || null); break;
      default: break;
    }
  }

  function flushRemote() {
    const q = queue.slice();
    queue = [];
    for (const it of q) {
      if (it.method === 'toast' && it.localAction) {
        // toast 已预分配 actionId，直接发送（不把内部 fn 放进消息）
        const args = it.args.slice();
        sendCall('toast', [args[0], args[1], args[2] || null]);
      } else {
        sendCall(it.method, it.args);
      }
    }
  }

  function fallbackLocal(opts) {
    if (mode !== 'pending') return;
    mode = 'local';
    hadRemote = false;
    if (timer) { clearTimeout(timer); timer = null; }
    CQ.panel = real;
    real.setCommandRouter(null);
    real.onConfig = proxy.onConfig;
    real.onClose = proxy.onClose;
    handlers.forEach((fn, cmd) => real.on(cmd, fn));
    try { real.mount(opts || {}); } catch (e) { /* ignore */ }
    const q = queue.slice();
    queue = [];
    for (const it of q) applyLocal(it.method, it.args, it.localAction || null);
    actions.clear();
  }

  proxy.mount = function (opts) {
    opts = opts || {};
    if (mode === 'local') { real.mount(opts); return; }
    mode = 'pending';
    hadRemote = false;
    queue = [];
    actions.clear();
    if (timer) clearTimeout(timer);
    let settled = false;
    const finishFail = () => {
      if (settled) return;
      settled = true;
      fallbackLocal(opts);
    };
    timer = setTimeout(finishFail, 1500);
    try {
      const p = chrome.runtime.sendMessage({ type: RELAY, to: 'host', from: clientId, kind: 'mount', cfg: opts.cfg });
      Promise.resolve(p).then(resp => {
        if (settled || mode !== 'pending') return;
        if (resp && resp.ok) {
          settled = true;
          clearTimeout(timer); timer = null;
          mode = 'remote';
          hadRemote = true;
          flushRemote();
        } else {
          finishFail();
        }
      }, finishFail);
    } catch (e) { finishFail(); }
  };

  proxy.destroy = function () {
    if (timer) { clearTimeout(timer); timer = null; }
    if (mode === 'local') { real.destroy(); return; }
    const wasActive = (mode === 'pending' || mode === 'remote');
    mode = 'idle';
    queue = [];
    if (wasActive) {
      fire({ type: RELAY, to: 'host', from: clientId, kind: 'destroy' });
    }
  };

  proxy.mounted = function () { return mode === 'pending' || mode === 'remote'; };

  proxy.on = function (cmd, fn) {
    handlers.set(cmd, fn);
    if (mode === 'local') real.on(cmd, fn);
  };
  proxy.setCommandRouter = function () { /* 子框架永远由 main 的 handlers 处理命令 */ };

  proxy.setStatus = function (text, tone) {
    if (mode === 'local') { real.setStatus(text, tone); return; }
    if (mode === 'pending') { queue.push({ method: 'setStatus', args: [text, tone] }); return; }
    if (mode === 'remote') sendCall('setStatus', [text, tone]);
  };
  proxy.setStats = function (text) {
    if (mode === 'local') { real.setStats(text); return; }
    if (mode === 'pending') { queue.push({ method: 'setStats', args: [text] }); return; }
    if (mode === 'remote') sendCall('setStats', [text]);
  };
  proxy.setFoot = function (text) {
    if (mode === 'local') { real.setFoot(text); return; }
    if (mode === 'pending') { queue.push({ method: 'setFoot', args: [text] }); return; }
    if (mode === 'remote') sendCall('setFoot', [text]);
  };
  proxy.setBusy = function (busy) {
    if (mode === 'local') { real.setBusy(busy); return; }
    if (mode === 'pending') { queue.push({ method: 'setBusy', args: [!!busy] }); return; }
    if (mode === 'remote') sendCall('setBusy', [!!busy]);
  };
  proxy.showResults = function (res, map) {
    // 结果行/答案都在顶层面板里渲染，子框架不传 Map（文本答案足够展示与复制）
    if (mode === 'local') { real.showResults(res, map); return; }
    if (mode === 'pending') { queue.push({ method: 'showResults', args: [res || null] }); return; }
    if (mode === 'remote') sendCall('showResults', [res || null]);
  };
  proxy.setPasteUnlocked = function (on) {
    if (mode === 'local') { real.setPasteUnlocked(on); return; }
    if (mode === 'pending') { queue.push({ method: 'setPasteUnlocked', args: [!!on] }); return; }
    if (mode === 'remote') sendCall('setPasteUnlocked', [!!on]);
  };
  proxy.toast = function (text, tone, action) {
    if (mode === 'local') { real.toast(text, tone, action); return; }
    let payload = null;
    let localAction = null;
    if (action && action.label) {
      const actionId = ++seq;
      if (typeof action.fn === 'function') actions.set(actionId, action.fn);
      payload = { label: action.label, actionId };
      localAction = action;
    }
    if (mode === 'pending') {
      queue.push({ method: 'toast', args: [text, tone, payload], localAction });
      return;
    }
    if (mode === 'remote' || (mode === 'idle' && hadRemote)) {
      // idle + hadRemote：blockSite 会先 destroy 再 toast 撤销提示，宿主端允许孤儿 toast
      sendCall('toast', [text, tone, payload]);
    }
  };

  chrome.runtime.onMessage.addListener((msg) => {
    if (!msg || msg.type !== WORKER) return;
    if (!clientId || msg.from !== clientId) return;
    if (msg.kind === 'cmd') {
      const fn = handlers.get(msg.cmd);
      if (typeof fn === 'function') {
        try { fn.apply(null, Array.isArray(msg.args) ? msg.args : []); } catch (e) { /* ignore */ }
      }
      return;
    }
    if (msg.kind === 'action') {
      const fn = actions.get(msg.actionId);
      actions.delete(msg.actionId);
      if (typeof fn === 'function') {
        try { fn(); } catch (e) { /* ignore */ }
      }
      return;
    }
    if (msg.kind === 'event' && msg.name === 'lost') {
      if (timer) { clearTimeout(timer); timer = null; }
      mode = 'idle';
      hadRemote = false;
      queue = [];
      actions.clear();
      return;
    }
    if (msg.kind === 'event' && msg.name === 'close') {
      if (timer) { clearTimeout(timer); timer = null; }
      mode = 'idle';
      queue = [];
      const cb = proxy.onClose;
      if (typeof cb === 'function') {
        try { cb(); } catch (e) { /* ignore */ }
      }
    }
  });

  proxy.onConfig = null;
  proxy.onClose = null;
  clientId = makeClientId();
  CQ.panel = proxy;
})(typeof globalThis !== 'undefined' ? globalThis : self);
