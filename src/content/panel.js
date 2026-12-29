/* 学习通AI助手  悬浮操作面板（Shadow DOM 隔离样式，可拖动/折叠） */
(function (root) {
  'use strict';
  const CQ = (root.CQ = root.CQ || {});
  const P = (CQ.panel = CQ.panel || {});

  const CSS = `
/* 配色遵循 60-30-10：
 * 60% 主色 --main：卡片与内容画布（占最大面积）；
 * 30% 辅助色 --secondary / --secondary-deep：顶栏、标签轨道、次级表面；
 * 10% 强调色 --accent：主按钮、开关/选中态、焦点与少量关键指示。
 * 所有颜色都来自 CQ.PANEL_THEMES 主题（松柏/黑白灰/海盐蓝/薰衣草紫/樱花粉/琥珀金/夜墨黑），
 * 通过 inline style 上的 CSS 自定义属性实时切换；不要在下列规则中写死某个主题的颜色。 */
:host { all: initial; }
* { box-sizing: border-box; font-family: "Microsoft YaHei","PingFang SC","Segoe UI",system-ui,sans-serif; }
.card {
  width: min(352px, calc(100vw - 16px));
  max-width: calc(100vw - 8px); max-height: calc(100vh - 8px);
  display: flex; flex-direction: column; position: relative;
  background: var(--main);
  border-radius: 12px; border: 1px solid var(--card-border);
  box-shadow: var(--card-shadow);
  overflow: hidden; user-select: none; color: var(--ink);
}
.head {
  flex: 0 0 auto;
  position: relative; display: flex; align-items: center; gap: 5px; padding: 7px 9px;
  background: var(--secondary-deep); color: var(--head-fg); cursor: move; font-size: 12px;
}
.head .logo-mark {
  width: 20px; height: 20px; border-radius: 6px; flex: 0 0 auto;
  display: inline-flex; align-items: center; justify-content: center;
  background: var(--pill-bg); border: 1px solid var(--pill-border);
  font-size: 9px; font-weight: 800; letter-spacing: -.2px; color: var(--pill-fg);
}
.head .title { font-weight: 600; flex: 0 1 auto; min-width: 0; letter-spacing: .2px; font-size: 13px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* 弹性占位把状态药丸推到紧贴标题的位置，并将设置/屏蔽/折叠/关闭按钮留在最右侧 */
.head .head-spacer { flex: 1 1 auto; min-width: 2px; }
.pill { flex: 0 0 auto; font-size: 10px; line-height: 14px; color: var(--pill-fg); background: var(--pill-bg); border: 1px solid var(--pill-border); padding: 1px 7px; border-radius: 999px; white-space: nowrap; }
.pill.ok { background: var(--pill-ok-bg); border-color: var(--pill-ok-bg); color: var(--pill-ok-fg); font-weight: 700; }
.pill.busy { background: var(--pill-busy-bg); border-color: var(--pill-busy-bg); color: var(--pill-busy-fg); font-weight: 700; }
.pill.err { background: var(--pill-err-bg); border-color: var(--pill-err-bg); color: var(--pill-err-fg); font-weight: 700; }
.head button {
  border: 0; background: transparent; color: var(--head-fg); opacity: .82; width: 20px; height: 20px;
  border-radius: 5px; cursor: pointer; font-size: 13px; line-height: 1; padding: 0;
  display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; transition: background .15s, opacity .15s;
}
.head button:hover { background: var(--pill-bg); opacity: 1; }
.head button.gear svg { width: 13px; height: 13px; display: block; }
.body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 9px 12px 10px; font-size: 11.5px; color: var(--ink); display: flex; flex-direction: column; }
.body::-webkit-scrollbar { width: 5px; height: 5px; }
.body::-webkit-scrollbar-thumb { background: var(--scroll); border-radius: 99px; }
.body::-webkit-scrollbar-track { background: transparent; }
.topbar { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; margin-bottom: 7px; }
.brief { flex: 1; min-width: 0; }
.status { display: flex; align-items: flex-start; gap: 5px; min-height: 16px; color: var(--status-fg); line-height: 1.4; font-weight: 600; font-size: 11.5px; }
.status::before { content: ''; width: 6px; height: 6px; margin-top: 4px; border-radius: 50%; background: var(--status-dot); box-shadow: 0 0 0 2px var(--status-ring); flex: 0 0 auto; }
.status.ok { color: var(--ok-fg); }
.status.ok::before { background: var(--ok-dot); box-shadow: 0 0 0 2px var(--ok-ring); }
.status.busy { color: var(--accent-ink); }
.status.busy::before { background: var(--accent); box-shadow: 0 0 0 2px var(--accent-ring); }
.status.err { color: var(--err-fg); }
.status.err::before { background: var(--err-dot); box-shadow: 0 0 0 2px var(--err-ring); }
.stats { margin-top: 1px; color: var(--muted); font-size: 10px; line-height: 1.4; }
.master { display: flex; align-items: center; gap: 6px; flex: 0 0 auto; font-size: 11px; font-weight: 600; color: var(--label-fg); padding-left: 8px; border-left: 1px solid var(--line); }
.master .sw { position: relative; flex: 0 0 auto; width: 32px; height: 18px; cursor: pointer; }
.master .sw input { position: absolute; opacity: 0; width: 0; height: 0; }
.master .sw i { display: block; width: 32px; height: 18px; border-radius: 999px; background: var(--switch-off); transition: background .18s; }
.master .sw i::after { content: ''; position: absolute; top: 2px; left: 2px; width: 14px; height: 14px; border-radius: 50%; background: var(--knob-bg); box-shadow: 0 1px 2px var(--knob-shadow); transition: left .18s; }
.master .sw input:checked + i { background: var(--accent); }
.master .sw input:checked + i::after { left: 16px; }
.tabs { flex: 0 0 auto; display: grid; grid-template-columns: 1fr 1fr; gap: 3px; padding: 3px; margin-bottom: 7px; background: var(--secondary); border: 1px solid var(--tabs-border); border-radius: 9px; }
.tabs .tab { display: flex; align-items: center; justify-content: center; gap: 5px; min-width: 0; border: 0; border-radius: 6px; padding: 5px 4px; background: transparent; color: var(--tab-fg); font-size: 12px; font-weight: 600; line-height: 1.25; cursor: pointer; white-space: nowrap; transition: background .14s, color .14s, box-shadow .14s; }
.tabs .tab svg { width: 14px; height: 14px; flex: 0 0 auto; display: block; }
.tabs .tab:hover { color: var(--tab-hover-fg); background: var(--tab-hover-bg); }
.tabs .tab.active { background: var(--active-tab-bg); color: var(--accent-ink); box-shadow: var(--shadow-sm), inset 0 -2px 0 var(--accent); }
.tabs .tab:active { transform: translateY(1px); }
.workspace { min-width: 0; }
.pane { padding: 1px 0 0; min-width: 0; display: none; flex-direction: column; }
.pane.active { display: flex; }
.pane-head { flex: 0 0 auto; display: flex; align-items: center; gap: 6px; margin-bottom: 6px; }
.pane-head > div { display: flex; align-items: baseline; gap: 6px; min-width: 0; }
.pane-icon { width: 22px; height: 22px; border-radius: 6px; display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; color: var(--pane-icon-fg); background: var(--pane-icon-bg); }
.pane-icon svg { width: 13px; height: 13px; display: block; }
.pane-title { font-size: 12px; font-weight: 700; color: var(--pane-title); line-height: 1.25; }
.pane-sub { font-size: 9.5px; color: var(--muted); line-height: 1.35; white-space: nowrap; }
.auto { flex: 0 0 auto; display: flex; flex-direction: column; gap: 5px; margin: 0; }
.auto button {
  width: 100%; padding: 7px 6px; border-radius: 7px; border: 1px solid transparent;
  background: var(--accent); color: var(--on-accent); font-size: 12px; font-weight: 700;
  cursor: pointer; box-shadow: none; transition: background .12s, transform .12s;
}
.auto button:hover { background: var(--accent-hover); }
.auto button:active { transform: translateY(1px); }
.auto button.running { background: var(--secondary-deep); border-color: var(--secondary-deep); color: var(--head-fg); }
.auto button.running:hover { background: var(--deep-hover); }
.auto .autotext { min-width: 0; color: var(--autotext-fg); font-size: 10.5px; line-height: 1.45; background: var(--autotext-bg); border: 1px solid var(--autotext-border); border-radius: 7px; padding: 6px 8px; min-height: 40px; white-space: pre-wrap; overflow-wrap: anywhere; }
.auto .autotext:empty { display: none; }
/* 播放倍速：放在看课栏顶部、四个选项一目了然；选中项用强调色实心高亮，不再是藏在底部的小下拉框。 */
.speed-box { flex: 0 0 auto; display: flex; align-items: center; gap: 8px; margin-bottom: 6px; padding: 5px 7px; border: 1px solid var(--tabs-border); border-radius: 8px; background: var(--surface-soft); }
.speed-title { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 4px; color: var(--pane-title); font-size: 11px; font-weight: 700; line-height: 1.2; white-space: nowrap; }
.speed-title::before { content: ''; width: 5px; height: 5px; border-radius: 50%; background: var(--accent); flex: 0 0 auto; }
.speed-opts { flex: 1 1 auto; min-width: 0; display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 3px; padding: 2px; border: 1px solid var(--tabs-border); border-radius: 8px; background: var(--secondary); }
.speed-opt { min-width: 0; border: 0; border-radius: 6px; padding: 4px 1px; background: transparent; color: var(--tab-fg); font: inherit; font-size: 10.5px; font-weight: 700; line-height: 1.3; cursor: pointer; white-space: nowrap; transition: background .12s, color .12s, box-shadow .12s; }
.speed-opt:hover { background: var(--tab-hover-bg); color: var(--tab-hover-fg); }
.speed-opt.active { background: var(--accent); color: var(--on-accent); box-shadow: var(--shadow-sm); }
.speed-opt:active { transform: translateY(1px); }
.speed-opt:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.watch-note { flex: 0 0 auto; margin-top: auto; padding-top: 7px; display: flex; align-items: center; gap: 4px; font-size: 9.5px; color: var(--watch-note); line-height: 1.4; }
.watch-note::before { content: ''; width: 4px; height: 4px; border-radius: 50%; background: var(--accent); flex: 0 0 auto; }
.results { max-height: 200px; overflow: auto; margin-bottom: 6px; border: 1px solid var(--line); border-radius: 8px; background: var(--surface-soft); user-select: text; -webkit-user-select: text; cursor: text; }
.results:empty { display: none; }
.results::-webkit-scrollbar { width: 5px; height: 5px; }
.results::-webkit-scrollbar-thumb { background: var(--scroll); border-radius: 99px; }
.results::-webkit-scrollbar-track { background: transparent; }
.resbar { display: flex; align-items: center; justify-content: space-between; gap: 4px; padding: 4px 6px; color: var(--resbar-fg); font-size: 9.5px; position: sticky; top: 0; background: var(--resbar-bg); border-bottom: 1px solid var(--line); z-index: 1; user-select: none; }
.mini { border: 1px solid var(--mini-border); background: var(--mini-bg); color: var(--mini-fg); border-radius: 5px; cursor: pointer; font-size: 10px; line-height: 14px; padding: 1px 6px; user-select: none; flex: 0 0 auto; transition: background .12s, color .12s, border-color .12s; }
.mini:hover { background: var(--mini-hover-bg); border-color: var(--mini-hover-border); color: var(--mini-hover-fg); }
.row { background: var(--surface); padding: 4px 6px; border-bottom: 1px solid var(--row-border); line-height: 1.42; }
.row:last-child { border-bottom: 0; }
.row .main { display: flex; align-items: center; flex-wrap: wrap; gap: 1px 2px; min-width: 0; }
.row .idx { display: inline-block; min-width: 17px; color: var(--accent-ink); font-weight: 700; }
.row .type { display: inline-block; background: var(--type-bg); color: var(--type-fg); border-radius: 3px; padding: 0 4px; margin-right: 3px; font-size: 9.5px; white-space: nowrap; }
.row .ans { font-weight: 700; color: var(--ans-fg); overflow-wrap: anywhere; }
.row .conf { color: var(--conf-fg); font-size: 10px; margin-left: 3px; }
.row .why { color: var(--why-fg); display: block; font-size: 10px; margin-top: 1px; line-height: 1.42; overflow-wrap: anywhere; }
.row .why.hint { color: var(--hint-fg); }
.row .acts { margin-left: auto; display: inline-flex; gap: 3px; flex: 0 0 auto; white-space: nowrap; padding-left: 3px; }
.row .acts .mini[data-retry-idx] { color: var(--accent-ink); border-color: var(--retry-border); background: var(--retry-bg); }
.row .acts .mini[data-retry-idx]:hover { background: var(--retry-hover-bg); }
pre.copy-plain { margin: 0; padding: 6px 8px; font: 11px/1.5 Consolas,"Microsoft YaHei",monospace; color: var(--pre-fg); white-space: pre-wrap; word-break: break-all; user-select: text; -webkit-user-select: text; background: var(--pre-bg); }
.row.ok { border-left: 2px solid var(--row-ok); }
.row.skip { border-left: 2px solid var(--row-skip); color: var(--row-skip-fg); }
.row.fail { border-left: 2px solid var(--row-fail); }
.row.pend { border-left: 2px solid var(--accent); }
.btns { flex: 0 0 auto; display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 4px; margin-top: auto; }
.btns button { min-width: 0; padding: 5px 3px; border-radius: 7px; cursor: pointer; border: 1px solid var(--btn-border); background: var(--btn-bg); color: var(--btn-fg); font-size: 11px; font-weight: 600; line-height: 1.3; white-space: nowrap; transition: background .12s, border-color .12s; }
.btns button:hover { background: var(--btn-hover-bg); border-color: var(--btn-hover-border); }
.btns .primary { grid-column: span 2; background: var(--accent); border-color: var(--accent); color: var(--on-accent); box-shadow: none; }
.btns .primary:hover { background: var(--accent-hover); border-color: var(--accent-hover); }
.btns .danger { color: var(--danger-fg); border-color: var(--danger-border); background: var(--danger-bg); }
.btns .danger:hover { background: var(--danger-hover-bg); border-color: var(--danger-hover-border); }
.btns button.on { background: var(--on-bg); border-color: var(--on-border); color: var(--on-fg); }
.btns button:disabled { opacity: .48; cursor: not-allowed; }
.foot { flex: 0 0 auto; margin-top: 6px; color: var(--foot-fg); font-size: 10px; line-height: 1.4; border-top: 1px solid var(--foot-border); padding-top: 6px; display: flex; align-items: center; gap: 5px; white-space: pre-wrap; overflow-wrap: anywhere; }
.foot:empty { display: none; }
.foot::before { content: ''; width: 4px; height: 4px; border-radius: 50%; background: var(--accent); flex: 0 0 auto; }
button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
/* 固定尺寸：页头/页签/页脚不参与收缩；工作区精确占用剩余高度，由当前页签自己纵向滚动。
 * 之前 workspace 可收缩、pane 却允许内容溢出，窗口偏矮且状态文案换行时会盖到页脚上。 */
.card.sized .body { overflow-y: hidden; }
.card.sized .workspace { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.card.sized .pane.active { flex: 1 1 0; min-height: 0; overflow-y: auto; overflow-x: hidden; overscroll-behavior: contain; }
.card.sized .pane-answer.active .results { flex: 1 1 0; min-height: 52px; max-height: none; }
/* 手动改大小：四条边 + 四个角都是可拖动热区（不显示成按钮，悬停时出现淡强调色提示） */
.resize-handle { position: absolute; z-index: 20; touch-action: none; background: transparent; transition: background .12s; }
.resize-handle:hover { background: var(--resize-hover-bg); }
.rh-n { top: 0; left: 14px; right: 14px; height: 5px; cursor: ns-resize; }
.rh-s { bottom: 0; left: 14px; right: 14px; height: 5px; cursor: ns-resize; }
.rh-e { right: 0; top: 14px; bottom: 14px; width: 5px; cursor: ew-resize; }
.rh-w { left: 0; top: 14px; bottom: 14px; width: 5px; cursor: ew-resize; }
.rh-nw { top: 0; left: 0; width: 12px; height: 12px; cursor: nwse-resize; }
.rh-ne { top: 0; right: 0; width: 12px; height: 12px; cursor: nesw-resize; }
.rh-sw { bottom: 0; left: 0; width: 12px; height: 12px; cursor: nesw-resize; }
.rh-se { bottom: 0; right: 0; width: 14px; height: 14px; cursor: nwse-resize; }
.rh-se::after { content: ''; position: absolute; right: 3px; bottom: 3px; width: 6px; height: 6px; border-right: 1.5px solid var(--grip); border-bottom: 1.5px solid var(--grip); border-radius: 0 0 3px 0; pointer-events: none; }
.rh-se:hover::after { border-color: var(--accent); }
.collapsed { height: auto !important; }
.collapsed .resize-handle { display: none; }
.collapsed .body { display: none; }
@media (max-width: 420px) {
  .body { padding: 8px 9px 9px; }
  .pane { padding-top: 1px; }
  .auto button { font-size: 11.5px; padding: 7px 4px; }
  .btns { grid-template-columns: repeat(3,minmax(0,1fr)); }
  .btns .primary { grid-column: span 2; }
}
`;


  let host = null, shadow = null, els = {}, cfg = null, ro = null;
  const handlers = new Map();
  let commandRouter = null; // 远程宿主模式下，把面板按钮/单题重试转发给题目所在的子框架
  const TAB_KEY = 'cqPanelActiveTab';
  const MIN_PANEL_W = 300, MIN_PANEL_H = 220, MAX_PANEL_W = 900, MAX_PANEL_H = 1000;
  const state = { busy: false, res: null, rowAnswers: new Map(), plainView: false, activeTab: 'answer' };

  function h(html) {
    const t = document.createElement('template');
    t.innerHTML = html.trim();
    return t.content.firstChild;
  }

  P.mount = function (opts) {
    const orphan = document.getElementById('cq-ai-panel-host');
    if (orphan && orphan !== host) orphan.remove(); // 扩展重载后孤儿世界的残留面板
    if (host && host.isConnected) return;
    cfg = opts.cfg || CQ.DEFAULT_CONFIG;
    host = document.createElement('div');
    host.id = 'cq-ai-panel-host';
    host.style.cssText = 'position:fixed;z-index:2147483000;top:120px;right:16px;';
    shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CSS;
    shadow.appendChild(style);

    const card = h(`
<div class="card" data-card>
  <div class="head" data-head>
    <span class="logo-mark" aria-hidden="true">AI</span>
    <span class="title">学习通AI助手</span>
    <span class="pill" data-pill>待识别</span>
    <span class="head-spacer" aria-hidden="true"></span>
    <button type="button" class="gear" title="打开设置" aria-label="打开设置" data-settings><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z"></path></svg></button>
    <button type="button" title="屏蔽本站（以后不再弹出悬浮窗）" aria-label="屏蔽本站" data-cmd="block" data-block>⊘</button>
    <button type="button" title="折叠/展开" aria-label="折叠或展开" data-min>−</button>
    <button type="button" title="关闭（刷新页面恢复）" aria-label="关闭悬浮窗（刷新页面恢复）" data-close>×</button>
  </div>
  <div class="body">
    <div class="topbar">
      <div class="brief">
        <div class="status" data-status>正在初始化</div>
        <div class="stats" data-stats></div>
      </div>
      <div class="master"><span>总开关</span><label class="sw" title="一键暂停/恢复全部功能"><input type="checkbox" data-master><i></i></label></div>
    </div>
    <div class="tabs" role="tablist" aria-label="答题与看课">
      <button type="button" class="tab active" role="tab" id="cq-tab-answer" data-tab="answer" aria-selected="true" aria-controls="cq-pane-answer" tabindex="0">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" fill="currentColor" stroke="none"></path><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z" fill="currentColor" stroke="none" opacity=".7"></path></svg>
        <span>答题</span>
      </button>
      <button type="button" class="tab" role="tab" id="cq-tab-watch" data-tab="watch" aria-selected="false" aria-controls="cq-pane-watch" tabindex="-1">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="4"></rect><path d="M10 9l5 3-5 3z" fill="currentColor" stroke="none"></path></svg>
        <span>看课</span>
      </button>
    </div>
    <div class="workspace">
      <section class="pane pane-answer active" id="cq-pane-answer" data-pane="answer" role="tabpanel" aria-labelledby="cq-tab-answer" aria-label="AI 答题">
        <div class="pane-head">
          <span class="pane-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3z" fill="currentColor" stroke="none"></path><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15z" fill="currentColor" stroke="none" opacity=".7"></path></svg></span>
          <div><div class="pane-title">AI 答题</div><div class="pane-sub">预览确认后回填</div></div>
        </div>
        <div class="results" data-results></div>
        <div class="btns">
          <button data-cmd="rescan">识别</button>
          <button data-cmd="answer" class="primary">AI 答题</button>
          <button data-cmd="retry" title="对置信度过低 / 未生成 / 填写失败的题重试，让 AI 输出最可能的答案">重试</button>
          <button data-cmd="apply">应用</button>
          <button data-cmd="clear">清空</button>
          <button data-cmd="submit" class="danger">交卷</button>
          <button data-cmd="paste" data-paste title="解除网页对粘贴的限制">粘贴:关</button>
        </div>
      </section>
      <section class="pane pane-watch" id="cq-pane-watch" data-pane="watch" role="tabpanel" aria-labelledby="cq-tab-watch" aria-label="自动看课" hidden>
        <div class="pane-head">
          <span class="pane-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="20" height="16" rx="4"></rect><path d="M10 9l5 3-5 3z" fill="currentColor" stroke="none"></path></svg></span>
          <div><div class="pane-title">自动看课</div><div class="pane-sub">视频 · 文档 / PPT</div></div>
        </div>
        <div class="speed-box" title="点击切换自动看课倍速，修改立即保存并应用到当前视频">
          <span class="speed-title">播放倍速</span>
          <div class="speed-opts" data-auto-speed role="radiogroup" aria-label="自动看课播放倍速">
            <button type="button" class="speed-opt" role="radio" aria-checked="false" data-speed="1">1×</button>
            <button type="button" class="speed-opt" role="radio" aria-checked="false" data-speed="1.25">1.25×</button>
            <button type="button" class="speed-opt" role="radio" aria-checked="false" data-speed="1.5">1.5×</button>
            <button type="button" class="speed-opt" role="radio" aria-checked="false" data-speed="2">2×</button>
          </div>
        </div>
        <div class="auto"><button type="button" data-cmd="autowatch" data-auto title="自动完成当前页的视频、文档/PPT 任务点（需先在设置页开启）">▶ 自动看课</button><span class="autotext" data-autotext>自动看课未开始</span></div>
        <div class="watch-note">本地运行 · 不使用 AI API</div>
      </section>
    </div>
    <div class="foot" data-foot></div>
  </div>
  <div class="resize-handle rh-n" data-resize="n" title="拖动上边缘调整悬浮窗大小" aria-hidden="true"></div>
  <div class="resize-handle rh-s" data-resize="s" title="拖动下边缘调整悬浮窗大小" aria-hidden="true"></div>
  <div class="resize-handle rh-e" data-resize="e" title="拖动右边缘调整悬浮窗大小" aria-hidden="true"></div>
  <div class="resize-handle rh-w" data-resize="w" title="拖动左边缘调整悬浮窗大小" aria-hidden="true"></div>
  <div class="resize-handle rh-ne" data-resize="ne" title="拖动右上角调整悬浮窗大小" aria-hidden="true"></div>
  <div class="resize-handle rh-nw" data-resize="nw" title="拖动左上角调整悬浮窗大小" aria-hidden="true"></div>
  <div class="resize-handle rh-se" data-resize="se" title="拖动右下角调整悬浮窗大小" aria-hidden="true"></div>
  <div class="resize-handle rh-sw" data-resize="sw" title="拖动左下角调整悬浮窗大小" aria-hidden="true"></div>
</div>`);
    shadow.appendChild(card);
    els = {
      card, head: card.querySelector('[data-head]'), pill: card.querySelector('[data-pill]'),
      status: card.querySelector('[data-status]'), stats: card.querySelector('[data-stats]'),
      results: card.querySelector('[data-results]'), foot: card.querySelector('[data-foot]'),
      min: card.querySelector('[data-min]'), close: card.querySelector('[data-close]'),
      block: card.querySelector('[data-block]'),
      settings: card.querySelector('[data-settings]'),
      master: card.querySelector('[data-master]'),
      autoBtn: card.querySelector('[data-auto]'), autoText: card.querySelector('[data-autotext]'), autoSpeed: card.querySelector('[data-auto-speed]'),
      tabs: Array.from(card.querySelectorAll('[data-tab]')),
      panes: Array.from(card.querySelectorAll('[data-pane]')),
      resizers: Array.from(card.querySelectorAll('[data-resize]'))
    };
    // 「答题 / 看课」左右两个分栏页签，同一时间只显示选中的一栏。
    // 选中项写入本标签页的 sessionStorage：刷新网页后仍停留在原页面（看课不会跳回答题），
    // 不同标签页互不影响；新标签页默认显示答题。
    const setActiveTab = (name, persist) => {
      const next = name === 'watch' ? 'watch' : 'answer';
      state.activeTab = next;
      els.tabs.forEach(b => {
        const on = b.dataset.tab === next;
        b.classList.toggle('active', on);
        b.setAttribute('aria-selected', on ? 'true' : 'false');
        b.tabIndex = on ? 0 : -1;
      });
      els.panes.forEach(p => {
        const on = p.dataset.pane === next;
        p.classList.toggle('active', on);
        if (on) p.removeAttribute('hidden'); else p.setAttribute('hidden', '');
      });
      if (persist) { try { sessionStorage.setItem(TAB_KEY, next); } catch (e) { /* ignore */ } }
    };
    let initialTab = 'answer';
    try {
      const savedTab = sessionStorage.getItem(TAB_KEY);
      if (savedTab === 'watch' || savedTab === 'answer') initialTab = savedTab;
    } catch (e) { /* ignore */ }
    setActiveTab(initialTab, false);
    els.tabs.forEach((btn, i) => {
      btn.addEventListener('click', () => setActiveTab(btn.dataset.tab, true));
      btn.addEventListener('keydown', e => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const other = els.tabs[i === 0 ? 1 : 0];
        setActiveTab(other.dataset.tab, true);
        other.focus();
      });
    });

    if (cfg.uiPos) {
      host.style.left = cfg.uiPos.x + 'px';
      host.style.top = cfg.uiPos.y + 'px';
      host.style.right = 'auto';
    }
    els.master.checked = cfg.masterEnabled !== false;
    els.close.textContent = '×';
    P.setPasteUnlocked(cfg.unlockPaste !== false);
    P.setTheme(cfg.panelTheme);
    if (cfg.uiCollapsed) {
      els.card.classList.add('collapsed');
      els.min.textContent = '+';
    } else {
      els.min.textContent = '−';
    }

    // 拖动
    let dragging = null;
    els.head.addEventListener('pointerdown', e => {
      // 顶栏里的所有按钮（含小齿轮）都不触发拖动；SVG 子元素也能通过 closest 识别。
      if (e.target && typeof e.target.closest === 'function' && e.target.closest('button')) return;
      dragging = { dx: e.clientX - host.getBoundingClientRect().left, dy: e.clientY - host.getBoundingClientRect().top };
      try { els.head.setPointerCapture(e.pointerId); } catch (e2) { /* 合成事件/无活动指针时忽略 */ }
    });
    // 边界判定：以浏览器窗口（视口）为界，拖动时面板始终保持完整可见
    const clampToViewport = () => {
      const vw = window.innerWidth || document.documentElement.clientWidth || 0;
      const vh = window.innerHeight || document.documentElement.clientHeight || 0;
      if (!vw || !vh || !host.isConnected) return;
      const w = host.offsetWidth, h = host.offsetHeight;
      let x = parseFloat(host.style.left);
      let y = parseFloat(host.style.top);
      if (Number.isNaN(x)) x = host.getBoundingClientRect().left;
      if (Number.isNaN(y)) y = host.getBoundingClientRect().top;
      x = Math.min(Math.max(0, x), Math.max(0, vw - w));
      y = Math.min(Math.max(0, y), Math.max(0, vh - h));
      host.style.left = x + 'px';
      host.style.top = y + 'px';
      host.style.right = 'auto';
    };
    // 注意：clampToViewport 需要 host.getBoundingClientRect()，必须在挂载到 DOM 之后调用
    window.addEventListener('resize', CQ.util.debounce(clampToViewport, 150));
    els.head.addEventListener('pointermove', e => {
      if (!dragging) return;
      const vw = window.innerWidth || document.documentElement.clientWidth || 0;
      const vh = window.innerHeight || document.documentElement.clientHeight || 0;
      const w = host.offsetWidth, h = host.offsetHeight;
      const x = Math.min(Math.max(0, e.clientX - dragging.dx), Math.max(0, vw - w));
      const y = Math.min(Math.max(0, e.clientY - dragging.dy), Math.max(0, vh - h));
      host.style.left = x + 'px';
      host.style.top = y + 'px';
      host.style.right = 'auto';
    });
    els.head.addEventListener('pointerup', () => {
      if (!dragging) return;
      dragging = null;
      const r = host.getBoundingClientRect();
      CQ.store.get().then(c => CQ.store.set({ ...c, uiPos: { x: Math.round(r.left), y: Math.round(r.top) } }));
    });

    // 手动调整悬浮窗大小：四条边 + 四个角均为拖动热区。
    // 首次调整时从当前视觉尺寸开始；可拖动上限受当前视口约束，缩小受最小尺寸保护。
    // 最终尺寸保存到 cqConfig.uiSize，位置保存沿用 uiPos（不改变头部拖动的保存行为）。
    let resizing = null;
    const applySizedBox = (w, h) => {
      els.card.style.width = Math.round(w) + 'px';
      els.card.style.height = Math.round(h) + 'px';
      els.card.classList.add('sized');
    };
    if (cfg.uiSize) {
      const vw = window.innerWidth || document.documentElement.clientWidth || 0;
      const vh = window.innerHeight || document.documentElement.clientHeight || 0;
      applySizedBox(Math.min(cfg.uiSize.w, Math.max(MIN_PANEL_W, vw - 8)), Math.min(cfg.uiSize.h, Math.max(MIN_PANEL_H, vh - 8)));
    }
    const finishResize = (e, save) => {
      if (!resizing) return;
      const hd = resizing.handle;
      resizing = null;
      try { if (e && hd.releasePointerCapture) hd.releasePointerCapture(e.pointerId); } catch (e2) { /* ignore */ }
      if (!save || !host) return;
      const r = host.getBoundingClientRect();
      CQ.store.get().then(c => CQ.store.set({ ...c, uiSize: { w: Math.round(r.width), h: Math.round(r.height) }, uiPos: { x: Math.round(r.left), y: Math.round(r.top) } }));
    };
    els.resizers.forEach(hd => {
      hd.addEventListener('pointerdown', e => {
        if ((e.button !== undefined && e.button !== 0) || !host || els.card.classList.contains('collapsed')) return;
        e.preventDefault(); e.stopPropagation();
        const r = host.getBoundingClientRect();
        resizing = { handle: hd, dir: hd.dataset.resize, sx: e.clientX, sy: e.clientY, left: r.left, top: r.top, right: r.right, bottom: r.bottom, w: r.width, h: r.height };
        if (!els.card.classList.contains('sized')) applySizedBox(r.width, r.height);
        try { hd.setPointerCapture(e.pointerId); } catch (e2) { /* 合成事件/无活动指针时忽略 */ }
      });
      hd.addEventListener('pointermove', e => {
        if (!resizing || resizing.handle !== hd) return;
        e.preventDefault();
        const d = resizing, dir = d.dir;
        const vw = window.innerWidth || document.documentElement.clientWidth || 0;
        const vh = window.innerHeight || document.documentElement.clientHeight || 0;
        let left = d.left, top = d.top, w = d.w, h = d.h;
        if (dir.includes('e')) {
          w = Math.max(MIN_PANEL_W, Math.min(MAX_PANEL_W, vw - d.left, d.w + (e.clientX - d.sx)));
        } else if (dir.includes('w')) {
          const maxW = Math.max(MIN_PANEL_W, Math.min(MAX_PANEL_W, d.right));
          w = Math.max(MIN_PANEL_W, Math.min(maxW, d.w - (e.clientX - d.sx)));
          left = d.right - w;
        }
        if (dir.includes('s')) {
          h = Math.max(MIN_PANEL_H, Math.min(MAX_PANEL_H, vh - d.top, d.h + (e.clientY - d.sy)));
        } else if (dir.includes('n')) {
          const maxH = Math.max(MIN_PANEL_H, Math.min(MAX_PANEL_H, d.bottom));
          h = Math.max(MIN_PANEL_H, Math.min(maxH, d.h - (e.clientY - d.sy)));
          top = d.bottom - h;
        }
        left = Math.max(0, Math.min(left, Math.max(0, vw - w)));
        top = Math.max(0, Math.min(top, Math.max(0, vh - h)));
        applySizedBox(w, h);
        host.style.left = Math.round(left) + 'px';
        host.style.top = Math.round(top) + 'px';
        host.style.right = 'auto';
      });
      hd.addEventListener('pointerup', e => { if (resizing && resizing.handle === hd) { e.preventDefault(); finishResize(e, true); } });
      hd.addEventListener('pointercancel', e => finishResize(e, false));
    });

    els.min.addEventListener('click', () => {
      const collapsed = els.card.classList.toggle('collapsed');
      els.min.textContent = collapsed ? '+' : '−';
      CQ.store.get().then(c => CQ.store.set({ ...c, uiCollapsed: collapsed }));
    });
    els.close.addEventListener('click', () => { P.destroy(); if (P.onClose) P.onClose(); });
    // 小齿轮：打开扩展设置页。优先用 Chrome 原生 openOptionsPage，老环境回退到后台消息。
    els.settings.addEventListener('click', () => {
      try {
        if (typeof chrome !== 'undefined' && chrome.runtime && typeof chrome.runtime.openOptionsPage === 'function') {
          chrome.runtime.openOptionsPage();
          return;
        }
      } catch (e) { /* 回退到后台消息 */ }
      try {
        if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.sendMessage) chrome.runtime.sendMessage({ type: CQ.MSG.OPEN_OPTIONS });
      } catch (e) { /* ignore */ }
    });
    els.master.addEventListener('change', async () => {
      const c = await CQ.store.get();
      const nc = { ...c, masterEnabled: els.master.checked };
      await CQ.store.set(nc);
      if (P.onConfig) P.onConfig(nc);
    });
    if (els.autoSpeed) {
      const opts = Array.from(els.autoSpeed.querySelectorAll('[data-speed]'));
      const chooseSpeed = async sp => {
        const n = Number(sp) || 2;
        syncSpeedUi(n);
        const c = await CQ.store.get();
        const nc = { ...c, autoWatchSpeed: n };
        await CQ.store.set(nc);
        if (P.onConfig) P.onConfig(nc);
      };
      opts.forEach((b, i) => {
        b.addEventListener('click', () => { chooseSpeed(b.dataset.speed); });
        b.addEventListener('keydown', e => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
          e.preventDefault();
          const other = opts[i === 0 ? opts.length - 1 : i - 1];
          const next = e.key === 'ArrowRight' ? (opts[i + 1] || opts[0]) : other;
          next.focus();
          chooseSpeed(next.dataset.speed);
        });
      });
      syncSpeedUi(cfg.autoWatchSpeed || 2);
    }
    card.querySelectorAll('[data-cmd]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (commandRouter) {
          try { commandRouter(btn.dataset.cmd, []); } catch (e) { /* ignore */ }
          return;
        }
        const fn = handlers.get(btn.dataset.cmd);
        if (fn) fn();
      });
    });
    // 结果区：复制 / 整段剪贴板视图 / 单题重试（事件委托，结果重绘后仍有效）
    els.results.addEventListener('click', e => {
      const t = e.target;
      if (!t || !t.closest) return;
      if (t.closest('[data-copy-all]')) { copyText(resultText(), '已复制全部结果'); return; }
      const plainBtn = t.closest('[data-plain]');
      if (plainBtn) { togglePlainView(); return; }
      const copyBtn = t.closest('[data-copy-idx]');
      if (copyBtn) {
        const idx = String(copyBtn.getAttribute('data-copy-idx'));
        copyText(state.rowAnswers.get(idx) || '', '已复制第 ' + idx + ' 题答案');
        return;
      }
      const retryBtn = t.closest('[data-retry-idx]');
      if (retryBtn) {
        const idx = Number(retryBtn.getAttribute('data-retry-idx'));
        if (commandRouter) {
          try { commandRouter('retry', [idx]); } catch (e) { /* ignore */ }
          return;
        }
        const fn = handlers.get('retry');
        if (fn) fn([idx]);
      }
    });

    // 挂到 <html> 而不是 <body>：部分学习通页面会给 body 加 transform / zoom / filter，
    // 这会让 position:fixed 变成相对 body 的包含块，面板随页面滚动跑出视口（表现为“悬浮窗不见了”）。
    // 挂到 documentElement 可避开 body 上的 transform/zoom，fixed 始终相对视口定位。
    (document.documentElement || document.body).appendChild(host);
    clampToViewport();
    // 面板内容异步增长（出结果、展开结果列表）或折叠时，re-clamp 保持整体留在视口内
    if (typeof ResizeObserver !== 'undefined') {
      try {
        ro = new ResizeObserver(CQ.util.debounce(clampToViewport, 50));
        ro.observe(host);
      } catch (e) { ro = null; }
    }
  };

  P.destroy = function () {
    if (ro) { try { ro.disconnect(); } catch (e) { /* ignore */ } ro = null; }
    if (host) { host.remove(); host = null; shadow = null; }
    state.res = null; state.rowAnswers = new Map(); state.plainView = false;
  };
  P.mounted = function () { return !!(host && host.isConnected); };

  P.on = function (cmd, fn) { handlers.set(cmd, fn); };
  P.setCommandRouter = function (fn) { commandRouter = typeof fn === 'function' ? fn : null; };

  // 实时换肤：主题来自设置页（CQ.PANEL_THEMES）。把选中主题的颜色写到卡片的 inline CSS 自定义属性上，
  // 只更新面板内颜色，不重建 DOM、不丢结果、不改位置。旧版本/未知主题回退到松柏配色。
  P.setTheme = function (name) {
    if (!els.card) return;
    const list = (CQ && CQ.PANEL_THEMES) || [];
    const theme = list.find(t => t.id === name) || list[0] || { id: 'sage', colors: {} };
    const colors = theme.colors || {};
    if (els.card.dataset.theme === theme.id && els.card.style.getPropertyValue('--main')) return;
    els.card.dataset.theme = theme.id;
    Object.keys(colors).forEach(k => els.card.style.setProperty('--' + k, colors[k]));
  };

  P.setStatus = function (text, tone) {
    if (!els.status) return;
    els.status.textContent = text || '';
    els.status.className = 'status' + (tone ? ' ' + tone : '');
    els.pill.textContent = tone === 'busy' ? '处理中' : (tone === 'ok' ? '已完成' : tone === 'err' ? '出错' : '待识别');
    els.pill.className = 'pill' + (tone ? ' ' + tone : '');
  };

  P.setStats = function (text) { if (els.stats) els.stats.innerHTML = text || ''; };
  P.setFoot = function (text) { if (els.foot) els.foot.textContent = text || ''; };

  // 倍速选项是四个分段按钮：选中项用强调色实心高亮，并通过 aria-checked 暴露给辅助技术。
  function syncSpeedUi(speed) {
    const n = Number(speed) || 2;
    if (!els.autoSpeed) return;
    els.autoSpeed.dataset.value = String(n);
    els.autoSpeed.querySelectorAll('[data-speed]').forEach(b => {
      const on = Number(b.dataset.speed) === n;
      b.classList.toggle('active', on);
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
  }

  P.setBusy = function (busy) {
    state.busy = busy;
    if (!els.card) return;
    els.card.querySelectorAll('[data-cmd="answer"], [data-cmd="retry"]').forEach(b => { b.disabled = busy; });
  };

  // 统一结果顺序：按题号升序展示。回填结果由 applied/skipped/failed 等不同状态桶返回，
  // 直接按桶拼接会让“未给出答案/低置信”的题跑到已作答的题前面；展示和复制都必须只看题号。
  function orderedResultItems(res) {
    const items = [];
    const seen = new Set();
    const add = (arr, tone) => {
      for (const it of arr || []) {
        if (!it) continue;
        const key = String(it.index);
        if (seen.has(key)) continue; // 同一题只显示一次（正常流程各状态桶互斥）
        seen.add(key);
        items.push({ it, tone });
      }
    };
    add(res.pending, 'pend');
    add(res.applied, 'ok');
    add(res.skipped, 'skip');
    add(res.failed, 'fail');
    items.sort((a, b) => {
      const ai = Number(a.it.index), bi = Number(b.it.index);
      const aOk = Number.isFinite(ai), bOk = Number.isFinite(bi);
      if (aOk && bOk && ai !== bi) return ai - bi;
      if (aOk !== bOk) return aOk ? -1 : 1;
      return 0;
    });
    return items;
  }

  P.showResults = function (res, map) {
    if (!els.results) return;
    state.res = res || null;
    state.rowAnswers = new Map();
    state.plainView = false;
    if (!res) { els.results.innerHTML = ''; return; }
    const rows = [];
    for (const { it, tone } of orderedResultItems(res)) {
      if (it.answer && it.answer.length) state.rowAnswers.set(String(it.index), it.answer.join('、'));
      rows.push(rowHtml(it, tone));
    }
    const bar = '<div class="resbar"><span>输出结果 · 可拖动选中复制</span><span><button type="button" class="mini" data-plain title="以纯文本整段展示，方便手动全选复制">文本</button> <button type="button" class="mini" data-copy-all title="复制全部结果">复制全部</button></span></div>';
    els.results.innerHTML = bar + (rows.join('') || '<div class="row">暂无结果</div>');
  };

  function resultText() {
    const res = state.res;
    if (!res) return '';
    return orderedResultItems(res).map(({ it }) => {
      const ans = (it.answer || []).join('、');
      return it.index + '. ' + (ans || '（无答案）');
    }).join('\n');
  }

  function togglePlainView() {
    if (!els.results || !state.res) return;
    state.plainView = !state.plainView;
    if (state.plainView) {
      const txt = resultText();
      const pre = document.createElement('pre');
      pre.className = 'copy-plain';
      pre.textContent = txt || '暂无结果';
      const keep = els.results.firstElementChild; // resbar
      els.results.innerHTML = '';
      if (keep) els.results.appendChild(keep);
      els.results.appendChild(pre);
      const pb = els.results.querySelector('[data-plain]');
      if (pb) pb.textContent = '列表';
      try {
        const range = document.createRange();
        range.selectNodeContents(pre);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      } catch (e) { /* ignore */ }
    } else {
      P.showResults(state.res, null);
    }
  }

  function copyText(text, okMsg) {
    if (!text) { P.toast('暂无可复制的内容', 'err'); return; }
    const done = () => P.toast(okMsg || ('已复制 ' + text.length + ' 字'), 'ok');
    const fail = () => P.toast('复制失败，请点「文本」手动全选复制', 'err');
    const fallback = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
        (document.body || document.documentElement).appendChild(ta);
        ta.select();
        ta.setSelectionRange(0, ta.value.length);
        const ok = document.execCommand && document.execCommand('copy');
        ta.remove();
        if (ok) done(); else fail();
      } catch (e) { fail(); }
    };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done, fallback);
      } else fallback();
    } catch (e) { fallback(); }
  }

  P.setPasteUnlocked = function (on) {
    if (!els.card) return;
    const b = els.card.querySelector('[data-cmd="paste"]');
    if (!b) return;
    b.textContent = on ? '粘贴:开' : '粘贴:关';
    b.classList.toggle('on', !!on);
    b.title = on ? '已自动屏蔽网页的禁止粘贴限制（点击关闭）' : '点击开启：解除网页禁止粘贴限制';
  };

  P.setAutoStatus = function (st) {
    if (!els.autoBtn || !els.autoText) return;
    if (st && st.speed && Number(st.speed) > 0) syncSpeedUi(Number(st.speed));
    const s = st || {};
    const finishedStates = ['done', 'partial', 'failed', 'stopped', 'empty'];
    const active = !!s.active && finishedStates.indexOf(s.status) === -1;
    els.autoBtn.textContent = active ? '■ 停止看课' : '▶ 自动看课';
    els.autoBtn.classList.toggle('running', active);
    let txt = s.message || '';
    if (active) {
      const total = Number(s.total) || 0, fin = Number(s.finished) || 0;
      txt = (total ? `进度 ${fin}/${total} · ` : '') + (txt || '正在看课…');
    } else if (s.status === 'done') txt = txt || '本页任务已完成';
    else if (s.status === 'partial' || s.status === 'failed') txt = txt || (s.status === 'partial' ? '部分任务处理失败，请检查状态' : '自动看课未完成，请重试');
    else if (s.status === 'empty') txt = txt || '本页没有找到待完成的视频或文档任务点';
    else if (s.status === 'stopped') txt = txt || '已暂停自动看课';
    else if (s.status === 'waiting') txt = txt || '页面已切换，正在等待新章节加载…';
    else txt = '自动看课未开始';
    els.autoText.textContent = txt;
    els.autoText.title = txt;
  };
  P.setAutoSpeed = function (speed) {
    const sp = Number(speed) || 2;
    syncSpeedUi(sp);
  };

  function rowHtml(it, tone) {
    const ans = (it.answer || []).join('、') || '';
    const conf = typeof it.confidence === 'number' ? it.confidence.toFixed(2) : '';
    const why = it.reason ? `<span class="why${it.lowConf ? ' hint' : ''}">${escapeHtml(it.reason)}</span>` : '';
    const reason = it.reason2 ? `<span class="why${it.lowConf ? ' hint' : ''}">${escapeHtml(it.reason2)}</span>` : why;
    const acts = [];
    if (ans) acts.push(`<button type="button" class="mini" data-copy-idx="${it.index}" title="复制该题答案">复制</button>`);
    if (it.canRetry) acts.push(`<button type="button" class="mini" data-retry-idx="${it.index}" title="让 AI 重试并输出最可能的答案">重试</button>`);
    return `<div class="row ${tone}" data-row-idx="${it.index}"><div class="main"><span class="idx">${it.index}</span><span class="type">${escapeHtml(CQ.TYPE_LABELS[it.type] || it.type || '')}</span><span class="ans">${escapeHtml(ans)}</span>${conf ? `<span class="conf">${conf}</span>` : ''}<span class="acts">${acts.join('')}</span></div>${reason}</div>`;
  }

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /* ---------- 轻提示 ---------- */
  let toastHost = null, toastTimer = null;
  P.toast = function (text, tone, action) {
    if (!toastHost) {
      toastHost = document.createElement('div');
      toastHost.style.cssText = 'position:fixed;left:50%;bottom:64px;transform:translateX(-50%);z-index:2147483001;';
      (document.documentElement || document.body).appendChild(toastHost);
      toastHost.attachShadow({ mode: 'open' }).innerHTML = '<style>' +
        '.wrap { display:flex; align-items:center; gap:10px; font-family:"Microsoft YaHei",system-ui,sans-serif; font-size:13px; padding:8px 14px;' +
        ' border-radius:8px; background:#2B4D43; color:#fff; box-shadow:0 4px 14px rgba(28,51,43,.22); white-space:nowrap; max-width:80vw; }' +
        '.msg { overflow:hidden; text-overflow:ellipsis; }' +
        'button { border:0; background:rgba(255,255,255,.22); color:#fff; font-size:12px; padding:3px 10px; border-radius:6px; cursor:pointer; }' +
        'button:hover { background:rgba(255,255,255,.36); }' +
        '</style><div class="wrap"><span class="msg"></span><button class="act" hidden></button></div>';
    }
    const box = toastHost.shadowRoot.querySelector('.wrap');
    const msg = toastHost.shadowRoot.querySelector('.msg');
    const btn = toastHost.shadowRoot.querySelector('.act');
    box.style.background = tone === 'err' ? '#8F3F35' : (tone === 'busy' ? '#9A5A32' : '#2B4D43');
    msg.textContent = text;
    if (action && action.label) {
      btn.hidden = false;
      btn.textContent = action.label;
      btn.onclick = () => {
        clearTimeout(toastTimer);
        if (toastHost) toastHost.remove();
        toastHost = null;
        try { if (action.fn) action.fn(); } catch (e) { /* ignore */ }
      };
    } else {
      btn.hidden = true;
      btn.onclick = null;
    }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { if (toastHost) toastHost.remove(); toastHost = null; }, action ? 12000 : 2600);
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
