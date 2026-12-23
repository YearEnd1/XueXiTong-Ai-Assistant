/* 学习通 AI 自动答题助手  粘贴解锁（隔离世界入口）
 * 许多答题页会拦截 paste / beforepaste / onpaste 阻止把 AI 答案粘贴进填空、简答（UEditor iframe）等编辑器。
 * 做法：
 *   1) 把页面主世界脚本 paste-main.js 以 <script src=chrome-extension://…> 注入页面；
 *      主世界脚本在 window 捕获阶段监听 paste，对可编辑目标 stopImmediatePropagation()，
 *      截断页面脚本的拦截逻辑；不调用 preventDefault()，浏览器默认粘贴照常执行。
 *   2) 本文件（隔离世界）也挂一份同名域捕获监听兜底。
 * 开关状态由 main.js 根据配置 unlockPaste（默认开启）调用 setEnabled 控制；
 * 关闭时在 <html> 上写 data-cq-paste-off="1"，主世界监听器读到后直接放行。 */
(function (root) {
  'use strict';
  const CQ = (root.CQ = root.CQ || {});
  const PU = (CQ.pasteUnlock = CQ.pasteUnlock || {});
  if (PU.__installed) return;
  PU.__installed = true;

  let active = false;
  let pageInstalled = false;
  let injecting = false;
  let isoBound = false;
  let pollTimer = null;

  const PASTE_OFF_ATTR = 'data-cq-paste-off';

  function isEditable(t) {
    if (!t || t.nodeType !== 1) return false;
    try { if (t.isContentEditable) return true; } catch (e) { /* ignore */ }
    const tag = t.tagName;
    if (tag === 'TEXTAREA') return !t.disabled && !t.readOnly;
    if (tag === 'INPUT') {
      const type = String(t.type || 'text').toLowerCase();
      if (!/^(text|search|url|email|tel|password|number)$/.test(type)) return false;
      return !t.disabled && !t.readOnly;
    }
    return false;
  }

  /* ---------- 隔离世界兜底 ---------- */
  function isoOnPaste(e) {
    if (!active) return;
    try {
      if (!isEditable(e.target)) return;
      e.stopImmediatePropagation();
    } catch (err) { /* ignore */ }
  }

  function ensureIso() {
    if (isoBound) return;
    try {
      root.document.addEventListener('paste', isoOnPaste, true);
      isoBound = true;
    } catch (e) { /* ignore */ }
  }

  /* ---------- 主世界脚本注入（外链脚本，不受页面内联脚本 CSP 影响） ---------- */
  function injectPage() {
    if (pageInstalled) return;
    try {
      const doc = root.document;
      if (!doc || !doc.documentElement) return;
      if (doc.documentElement.hasAttribute('data-cq-paste-main')) { pageInstalled = true; return; }
      if (injecting) return;
      const runtime = (typeof chrome !== 'undefined' && chrome.runtime) || root.chrome && root.chrome.runtime;
      if (!runtime || !runtime.getURL) return;
      injecting = true;
      const s = doc.createElement('script');
      s.src = runtime.getURL('src/content/paste-main.js');
      s.async = false;
      (doc.head || doc.documentElement).appendChild(s);
      // 外链脚本异步加载：读取主世界脚本写回的 DOM 标记确认生效
      setTimeout(() => {
        injecting = false;
        try { pageInstalled = doc.documentElement.hasAttribute('data-cq-paste-main'); } catch (e) { pageInstalled = false; }
        try { if (s.parentNode) s.remove(); } catch (e) { /* ignore */ }
      }, 250);
    } catch (e) {
      injecting = false;
      pageInstalled = false;
    }
  }

  PU.setEnabled = function (on) {
    active = !!on;
    try {
      const de = root.document && root.document.documentElement;
      if (!de) return;
      if (active) {
        de.removeAttribute(PASTE_OFF_ATTR);
        ensureIso();
        injectPage();
        if (!pollTimer) {
          pollTimer = setInterval(() => {
            if (!active) return;
            if (!pageInstalled) injectPage();
            ensureIso();
          }, 1500);
        }
      } else {
        de.setAttribute(PASTE_OFF_ATTR, '1');
      }
    } catch (e) { /* ignore */ }
  };

  PU.isEnabled = function () { return active; };
  PU.isInstalled = function () { return pageInstalled; };
})(typeof globalThis !== 'undefined' ? globalThis : self);
