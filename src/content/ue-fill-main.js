/* 学习通 AI 自动答题助手 - UEditor 主世界桥（外链脚本，由 filler.js 注入）
 * 隔离世界拿不到页面上的 window.UE；本脚本运行在页面主世界，负责调用 UE.getEditor(name).setContent(text)。
 * 通信：documentElement 上的 DOM 属性 data-cq-ue-request / data-cq-ue-result + __cq_ue_request 事件。
 * 使用 DOM 属性而不用 CustomEvent.detail，是为了避免 Chrome 隔离世界/主世界之间对象跨世界的权限问题。 */
(function () {
  'use strict';
  var doc = document;
  var root = doc.documentElement;
  if (!root) return;
  if (root.getAttribute('data-cq-ue-main') === '1') return;
  try { root.setAttribute('data-cq-ue-main', '1'); } catch (e) { /* ignore */ }

  var REQ = 'data-cq-ue-request';
  var RES = 'data-cq-ue-result';
  var lastRid = '';
  var busy = false;

  function htmlToText(s) {
    return String(s == null ? '' : s)
      .replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&amp;/gi, '&')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function findEditor(name) {
    try {
      var UE = window.UE;
      if (!UE || typeof UE.getEditor !== 'function') return null;
      var ed = null;
      try { ed = UE.getEditor(name); } catch (e) { ed = null; }
      if (ed) return ed;
      try {
        var list = UE.instants || UE.instances || {};
        for (var k in list) {
          if (!Object.prototype.hasOwnProperty.call(list, k)) continue;
          var e2 = list[k];
          if (!e2) continue;
          if (e2.key === name || (e2.options && (e2.options.textareaName === name || e2.options.editorId === name))) return e2;
        }
      } catch (e2) { /* ignore */ }
      return null;
    } catch (e) { return null; }
  }

  function writeEditor(ed, text) {
    return new Promise(function (resolve) {
      var finished = false;
      var timer = 0;
      function finish(ok, reason, content) {
        if (finished) return;
        finished = true;
        if (timer) { clearTimeout(timer); timer = 0; }
        resolve({ ok: !!ok, reason: String(reason || ''), content: String(content || '') });
      }
      function doSet() {
        if (finished) return;
        try {
          ed.setContent(text);
        } catch (e) {
          finish(false, 'set:' + String(e && e.message || e));
          return;
        }
        setTimeout(function () {
          if (finished) return;
          try {
            try { if (typeof ed.sync === 'function') ed.sync(); } catch (e) { /* ignore */ }
            var html = '';
            try { if (typeof ed.getContent === 'function') html = String(ed.getContent() || ''); } catch (e) { /* ignore */ }
            try { if (typeof ed.fireEvent === 'function') ed.fireEvent('contentChange'); } catch (e) { /* ignore */ }
            try { if (typeof ed.fireEvent === 'function') ed.fireEvent('contentchange'); } catch (e) { /* ignore */ }
            if (text && !htmlToText(html)) { finish(false, 'empty-after-set', html); return; }
            finish(true, '', html);
          } catch (e) {
            finish(false, 'check:' + String(e && e.message || e));
          }
        }, 60);
      }
      try {
        var ready = true;
        try { if (typeof ed.isReady === 'function') ready = !!ed.isReady(); } catch (e) { ready = true; }
        if (ready) { doSet(); return; }
        var called = false;
        var onReady = function () {
          if (called || finished) return;
          called = true;
          if (timer) { clearTimeout(timer); timer = 0; }
          doSet();
        };
        try { if (typeof ed.ready === 'function') ed.ready(onReady); } catch (e) { /* ignore */ }
        try { if (typeof ed.addListener === 'function') ed.addListener('ready', onReady); } catch (e) { /* ignore */ }
        timer = setTimeout(function () { onReady(); }, 1200);
      } catch (e) {
        doSet();
      }
    });
  }

  function processRequest() {
    if (busy) return;
    var raw = '';
    try { raw = root.getAttribute(REQ) || ''; } catch (e) { return; }
    if (!raw) return;
    var req = null;
    try { req = JSON.parse(raw); } catch (e) { return; }
    if (!req || !req.rid || req.rid === lastRid) return;
    busy = true;
    var rid = req.rid;
    var done = function (ok, reason, content) {
      busy = false;
      lastRid = rid;
      var result = { rid: rid, ok: !!ok, reason: String(reason || ''), contentLen: content ? String(content).length : 0 };
      try { root.setAttribute(RES, JSON.stringify(result)); } catch (e) { /* ignore */ }
    };
    var want = String(req.text == null ? '' : req.text);
    try {
      var ed = findEditor(req.name);
      if (!ed) { done(false, 'editor-not-found'); return; }
      writeEditor(ed, want).then(function (r) {
        if (!r.ok && r.reason === 'empty-after-set') {
          /* 某些 UEditor 版本 setContent 后内容异步就绪，稍等再读一次 getContent */
          setTimeout(function () {
            try {
              var html = (ed && typeof ed.getContent === 'function') ? String(ed.getContent() || '') : '';
              if (!want || htmlToText(html)) { done(true, 'late-check', html); return; }
            } catch (e) { /* ignore */ }
            done(false, r.reason, r.content);
          }, 400);
          return;
        }
        done(r.ok, r.reason, r.content);
      }).catch(function (e) {
        done(false, 'promise:' + String(e && e.message || e));
      });
    } catch (e) {
      done(false, 'exception:' + String(e && e.message || e));
    }
  }

  var scheduled = false;
  function scheduleCheck() {
    if (scheduled || busy) return;
    scheduled = true;
    setTimeout(function () { scheduled = false; processRequest(); }, 0);
  }
  try { window.addEventListener('__cq_ue_request', scheduleCheck); } catch (e) { /* ignore */ }
  try { root.addEventListener('__cq_ue_request', scheduleCheck); } catch (e) { /* ignore */ }
  /* 双保险：主世界轮询属性，避免个别环境下自定义事件不跨世界 */
  setInterval(function () {
    if (busy) return;
    try {
      var raw = root.getAttribute(REQ) || '';
      if (!raw) return;
      var req = JSON.parse(raw);
      if (req && req.rid && req.rid !== lastRid) processRequest();
    } catch (e) { /* ignore */ }
  }, 120);
})();
