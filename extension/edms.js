/*
 * 文書編輯（edms.tycg.gov.tw/DocEditorHome）：
 *   - 從公文系統清單按「✍ 簽辦」選好範本後，編輯器打開時自動填入便簽
 *   - 左下角也有「✍ 簽辦範本」小面板，可直接在編輯器裡套用
 * 只填入，不按儲存、不按傳送；由使用者檢查後自己按。
 */
(function () {
  'use strict';
  if (window.__gwEdms) return;
  window.__gwEdms = true;

  const T = globalThis.GW_SIGN_TEMPLATES || [];
  const C = globalThis.GW_FILE_CLASSES || [];
  const MAX_AGE = 3 * 60 * 1000;

  // ---------- 畫面：左下角分流高亮引導（簽辦模式 vs 決行歸檔模式）＋訊息 ----------
  const host = document.createElement('div');
  host.id = 'gw-sign-host';
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = `
    <style>
      :host { all: initial; }
      .wrap { position: fixed; left: 56px; bottom: 18px; z-index: 2147483000; font: 14px/1.5 "Microsoft JhengHei", "PingFang TC", "Noto Sans TC", sans-serif; color: #1c2a21; }
      button { font: inherit; cursor: pointer; }
      .mode-sign[hidden], .mode-archive[hidden] { display: none !important; }

      /* 左下角高亮主按鈕（共用骨架） */
      .fab {
        position: relative; display: inline-flex; align-items: center; gap: 7px;
        border: 2px solid rgba(255,255,255,.92);
        color: #fff; border-radius: 999px; padding: 10px 16px;
        font-size: 15px; font-weight: 700; letter-spacing: .03em;
        transition: transform .16s ease, box-shadow .16s ease, background .16s ease;
      }
      .fab:hover { transform: translateY(-2px); animation: none; }
      .fab:active { transform: translateY(0); }
      .fab:disabled { opacity: .78; cursor: wait; transform: none; animation: none; }
      .fab-icon { font-size: 16px; line-height: 1; }
      .fab-badge {
        display: inline-block; padding: 1px 7px; border-radius: 999px;
        font-size: 12px; font-weight: 800; line-height: 1.4;
        box-shadow: 0 1px 2px rgba(0,0,0,.15);
      }
      .fab-arrow { font-size: 11px; opacity: .9; transition: transform .18s ease; }

      /* 簽辦模式：翠綠高亮 */
      .fab-sign {
        background: linear-gradient(135deg, #167942 0%, #24a85a 100%);
        box-shadow: 0 6px 18px rgba(22, 121, 66, .42), 0 0 0 0 rgba(36, 168, 90, .55);
        animation: gw-fab-pulse 2.4s ease-out infinite;
      }
      .fab-sign:hover {
        background: linear-gradient(135deg, #126637 0%, #1e964f 100%);
        box-shadow: 0 10px 24px rgba(22, 121, 66, .52);
      }
      .fab-sign[aria-expanded="true"] {
        background: #14532d;
        box-shadow: 0 4px 12px rgba(20, 83, 45, .38);
        animation: none;
      }
      .fab-sign[aria-expanded="true"] .fab-arrow { transform: rotate(180deg); }
      .fab-sign .fab-badge { background: #fde047; color: #14532d; }
      .fab-sign .fab-badge.warn { background: #fed7aa; color: #9a3412; }

      @keyframes gw-fab-pulse {
        0%   { box-shadow: 0 6px 18px rgba(22, 121, 66, .42), 0 0 0 0 rgba(36, 168, 90, .62); }
        65%  { box-shadow: 0 6px 18px rgba(22, 121, 66, .42), 0 0 0 13px rgba(36, 168, 90, 0); }
        100% { box-shadow: 0 6px 18px rgba(22, 121, 66, .42), 0 0 0 0 rgba(36, 168, 90, 0); }
      }

      /* 決行歸檔模式：寶藍高亮（與簽辦流程視覺明確區隔） */
      .fab-archive {
        background: linear-gradient(135deg, #1d4ed8 0%, #2563eb 100%);
        box-shadow: 0 6px 18px rgba(29, 78, 216, .42), 0 0 0 0 rgba(59, 130, 246, .55);
        animation: gw-archive-pulse 2.4s ease-out infinite;
      }
      .fab-archive:hover {
        background: linear-gradient(135deg, #1e40af 0%, #1d4ed8 100%);
        box-shadow: 0 10px 24px rgba(29, 78, 216, .52);
      }
      .fab-archive .fab-badge { background: #fde047; color: #1e3a8a; }
      /* 熟手模式降噪：使用 3 次以上後停止呼吸脈衝、尺寸略微精巧，不干擾閱讀 */
      .fab.calm { animation: none; padding: 8px 14px; font-size: 14px; }
      .fab.calm:hover { transform: translateY(-2px); }

      @keyframes gw-archive-pulse {
        0%   { box-shadow: 0 6px 18px rgba(29, 78, 216, .42), 0 0 0 0 rgba(59, 130, 246, .62); }
        65%  { box-shadow: 0 6px 18px rgba(29, 78, 216, .42), 0 0 0 13px rgba(59, 130, 246, 0); }
        100% { box-shadow: 0 6px 18px rgba(29, 78, 216, .42), 0 0 0 0 rgba(59, 130, 246, 0); }
      }

      /* 首次／引導提示氣泡（共用結構） */
      .guide {
        display: none; position: absolute; left: 0; bottom: 58px; width: 274px;
        color: #fff; border-radius: 12px;
        padding: 11px 12px 10px;
        animation: gw-guide-float 2.6s ease-in-out infinite;
      }
      .guide.show { display: block; }
      .guide::after {
        content: ""; position: absolute; left: 26px; bottom: -9px;
        width: 14px; height: 14px; transform: rotate(45deg);
      }
      .guide-sign {
        background: #133a22; border: 2px solid #4ade80;
        box-shadow: 0 12px 28px rgba(19, 58, 34, .34);
      }
      .guide-sign::after { background: #133a22; border-right: 2px solid #4ade80; border-bottom: 2px solid #4ade80; }
      .guide-sign .guide-desc { color: #ecfdf5; }
      .guide-sign .guide-open { background: #4ade80; color: #0f321c; }
      .guide-sign .guide-open:hover { background: #86efac; }
      .guide-sign .guide-ok { color: #bbf7d0; }

      .guide-archive {
        background: #172554; border: 2px solid #60a5fa;
        box-shadow: 0 12px 28px rgba(23, 37, 84, .36);
      }
      .guide-archive::after { background: #172554; border-right: 2px solid #60a5fa; border-bottom: 2px solid #60a5fa; }
      .guide-archive .guide-desc { color: #eff6ff; }
      .guide-archive .guide-open { background: #60a5fa; color: #0f172a; }
      .guide-archive .guide-open:hover { background: #93c5fd; }
      .guide-archive .guide-ok { color: #bfdbfe; }

      .guide-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 4px; }
      .guide-title { font-size: 14px; font-weight: 800; color: #fde047; }
      .guide-x {
        border: 0; background: transparent; color: rgba(255,255,255,.78);
        font-size: 14px; line-height: 1; padding: 2px 4px; border-radius: 4px;
      }
      .guide-x:hover { color: #fff; background: rgba(255,255,255,.14); }
      .guide-desc { margin: 0 0 9px; font-size: 12.5px; line-height: 1.5; }
      .guide-actions { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
      .guide-open {
        border: 0; font-size: 12.5px; font-weight: 800;
        padding: 5px 11px; border-radius: 999px;
      }
      .guide-ok {
        border: 0; background: transparent; font-size: 12px; padding: 4px 6px;
        text-decoration: underline; text-underline-offset: 2px;
      }
      .guide-ok:hover { color: #fff; }

      @keyframes gw-guide-float {
        0%, 100% { transform: translateY(0); }
        50%      { transform: translateY(-4px); }
      }

      /* 展開後的簽辦範本面板 */
      .panel { display: none; position: absolute; left: 0; bottom: 58px; width: 316px; background: #fff; border: 2px solid #1e874b;
        border-radius: 12px; box-shadow: 0 12px 30px rgba(0,0,0,.26); padding: 12px; }
      .panel.open { display: block; }
      .panel-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin: 0 0 8px; }
      .panel h2 { font-size: 15px; font-weight: 800; margin: 0; color: #14532d; }
      .panel-x { border: 0; background: #eef5f0; color: #2f553c; border-radius: 6px; padding: 2px 7px; font-size: 13px; }
      .panel-x:hover { background: #dbece0; color: #14532d; }
      .cls { display: flex; gap: 10px; flex-wrap: wrap; margin: 0 0 8px; font-size: 13px; }
      .tpl { display: block; width: 100%; text-align: left; margin: 0 0 6px; padding: 7px 9px; border: 1px solid #c9d8cd; background: #f4f8f5; border-radius: 8px; transition: background .12s ease, border-color .12s ease; }
      .tpl:hover { background: #e2eee4; border-color: #24a85a; }
      .tpl.rec { border: 2px solid #eab308; background: #fefce8; }
      .tpl.rec:hover { background: #fef9c3; }
      .rec-pill { display: inline-block; margin-right: 4px; padding: 0 6px; border-radius: 999px; background: #f59e0b; color: #fff; font-size: 11px; font-weight: 700; }
      .rec-note { font-size: 12px; color: #92400e; background: #fef9c3; border: 1px solid #fde047; border-radius: 6px; padding: 4px 8px; margin: 0 0 7px; }
      .email-back { position: fixed; inset: 0; z-index: 2147483050; background: rgba(15,23,42,.5); display: flex; align-items: center; justify-content: center; padding: 16px; }
      .email-card { width: min(620px, 100%); max-height: 86vh; display: flex; flex-direction: column; background: #fff; color: #1e293b; border-radius: 12px; overflow: hidden; box-shadow: 0 18px 46px rgba(0,0,0,.35); }
      .email-h { display: flex; align-items: center; justify-content: space-between; padding: 11px 15px; background: #0f766e; color: #fff; font-weight: 700; font-size: 15px; }
      .email-h button { border: 0; background: rgba(255,255,255,.18); color: #fff; border-radius: 6px; padding: 2px 8px; }
      .email-b { padding: 12px 15px; overflow-y: auto; font-size: 13.5px; }
      .email-b input { width: 100%; box-sizing: border-box; padding: 7px 10px; border: 1px solid #cbd5e1; border-radius: 6px; margin: 4px 0 10px; font: inherit; }
      .email-prev { white-space: pre-wrap; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 9px 11px; max-height: 220px; overflow-y: auto; font-size: 13px; line-height: 1.55; }
      .email-f { display: flex; flex-wrap: wrap; gap: 8px; justify-content: flex-end; padding: 10px 15px; border-top: 1px solid #e2e8f0; background: #f8fafc; }
      .em-btn { border: 1px solid #cbd5e1; background: #fff; color: #1e293b; border-radius: 8px; padding: 6px 12px; font-weight: 700; font-size: 13px; }
      .em-btn.pri { background: #0f766e; border-color: #0f766e; color: #fff; }
      .tpl small { display: block; color: #3d4f43; font-size: 12px; }
      .note { display: block; font-size: 12px; color: #3d4f43; margin: 4px 0 0; }
      .toast { position: fixed; left: 0; right: 0; bottom: 0; width: 100%; box-sizing: border-box; padding: 9px 18px; border-radius: 0;
        background: rgba(15, 23, 42, .94); backdrop-filter: blur(8px); color: #f8fafc; border-top: 2px solid #22c55e;
        box-shadow: 0 -4px 20px rgba(15, 23, 42, .22); display: none; z-index: 2147483001;
        animation: gw-toast-in .18s ease-out; }
      @keyframes gw-toast-in { from { opacity: 0; transform: translateY(100%); } to { opacity: 1; transform: translateY(0); } }
      .toast.show { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
      .toast.err { background: rgba(127, 29, 29, .96); border-top-color: #f87171; }
      .toast-body { display: flex; align-items: center; justify-content: flex-start; gap: 12px; flex: 1; min-width: 0; flex-wrap: wrap; }
      .toast-msg { font-size: 13px; line-height: 1.4; font-weight: 500; white-space: pre-line; }
      .toast-actions { display: inline-flex; align-items: center; gap: 6px; flex: none; order: -1; }
      .toast-btn { border: 1px solid rgba(255, 255, 255, .22); border-radius: 999px; padding: 4px 11px; font-size: 12.5px; font-weight: 700; cursor: pointer; background: rgba(255, 255, 255, .1); color: #e2e8f0; transition: background .12s ease, transform .1s ease; white-space: nowrap; }
      .toast-btn.pri { border-color: #22c55e; background: #16a34a; color: #fff; box-shadow: 0 2px 8px rgba(22, 163, 74, .35); }
      .toast-btn:hover { background: rgba(255, 255, 255, .2); transform: translateY(-1px); }
      .toast-btn.pri:hover { background: #15803d; }
      .toast-x { border: 0; background: transparent; color: #94a3b8; border-radius: 999px; width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; font-size: 13px; flex: none; cursor: pointer; }
      .toast-x:hover { background: rgba(255, 255, 255, .14); color: #fff; }
      .toast.err .toast-x { color: #fecaca; }
      button:focus-visible, input:focus-visible { outline: 3px solid #c0392b; outline-offset: 2px; }

      @media (prefers-reduced-motion: reduce) {
        .fab, .guide { animation: none; transition: none; }
      }
    </style>
    <div class="wrap">
      <!-- 簽辦流程專用 UI（主辦公文） -->
      <div class="mode-sign">
        <div class="guide guide-sign" role="region" aria-label="快速簽辦功能引導">
          <div class="guide-head">
            <span class="guide-title">✨ 點這裡一鍵自動簽辦</span>
            <button class="guide-x" type="button" aria-label="關閉簽辦提示">✕</button>
          </div>
          <p class="guide-desc">不用重複手打便簽！點開選範本，自動填好檔號、決行層級與擬辦內容。</p>
          <div class="guide-actions">
            <button class="guide-open" type="button">立即打開範本 →</button>
            <button class="guide-ok" type="button">我知道了</button>
          </div>
        </div>
        <div class="panel" role="dialog" aria-label="簽辦範本">
          <div class="panel-head">
            <h2>✍ 簽辦範本（自動填便簽）</h2>
            <button class="panel-x" type="button" aria-label="關閉簽辦範本">✕</button>
          </div>
          <div class="cls" role="radiogroup" aria-label="檔號"></div>
          <div class="list"></div>
          <label class="note"><input type="checkbox" class="auto"> 填好後自動傳送（陳核／會辦，系統會先儲存）</label>
        </div>
        <button class="fab fab-sign" type="button" aria-expanded="false" title="點這裡開啟一鍵簽辦範本，自動填好檔號、決行層級與便簽內容">
          <span class="fab-icon" aria-hidden="true">⚡</span>
          <span class="fab-text">一鍵簽辦範本</span>
          <span class="fab-badge">快速</span>
          <span class="fab-arrow" aria-hidden="true">▲</span>
        </button>
      </div>

      <!-- 決行歸檔專用 UI（決行公文） -->
      <div class="mode-archive" hidden>
        <div class="guide guide-archive" role="region" aria-label="一鍵歸檔功能引導">
          <div class="guide-head">
            <span class="guide-title">🗄 決行公文可直接一鍵歸檔</span>
            <button class="guide-x" type="button" aria-label="關閉歸檔提示">✕</button>
          </div>
          <p class="guide-desc">這份公文已進入決行階段，點下方按鈕就能自動「傳送歸檔 → 檔管人員」。</p>
          <div class="guide-actions">
            <button class="guide-open" type="button">立即一鍵歸檔 →</button>
            <button class="guide-ok" type="button">我知道了</button>
          </div>
        </div>
        <button class="fab fab-archive" type="button" title="存查歸檔：自動執行「傳送歸檔 → 檔管人員」並完成確定">
          <span class="fab-icon" aria-hidden="true">🗄</span>
          <span class="fab-text">一鍵歸檔</span>
          <span class="fab-badge">決行存查</span>
        </button>
      </div>
    </div>
    <div class="toast" role="status" aria-live="polite">
      <div class="toast-body">
        <div class="toast-msg"></div>
        <div class="toast-actions" hidden></div>
      </div>
      <button class="toast-x" type="button" aria-label="關閉提示">✕</button>
    </div>`;
  const $ = (s) => shadow.querySelector(s);
  const modeSign = $('.mode-sign');
  const modeArchive = $('.mode-archive');
  const panel = $('.panel');
  const fab = $('.fab-sign');
  const fabBadge = $('.fab-sign .fab-badge');
  const guide = $('.guide-sign');
  const archiveBtn = $('.fab-archive');
  const archiveText = $('.fab-archive .fab-text');
  const archiveGuide = $('.guide-archive');
  const toast = $('.toast');
  const toastMsg = $('.toast-msg');
  const toastActions = $('.toast-actions');
  let toastTimer = 0;
  let guideDismissed = false;
  let fabUsedCount = 0;
  let archiveGuideDismissed = false;
  let archiveUsedCount = 0;
  let storageLoaded = false;
  let isArchiveMode = false;
  let running = false;
  let archiving = false;
  $('.toast-x').addEventListener('click', () => toast.classList.remove('show'));
  function say(msg, err, ms, actions) {
    toastMsg.textContent = msg;
    toast.classList.toggle('err', !!err);
    toastActions.textContent = '';
    if (Array.isArray(actions) && actions.length) {
      for (const act of actions) {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'toast-btn' + (act.pri ? ' pri' : '');
        b.textContent = act.label;
        b.addEventListener('click', act.onClick);
        toastActions.appendChild(b);
      }
      toastActions.hidden = false;
    } else {
      toastActions.hidden = true;
    }
    toast.classList.add('show');
    clearTimeout(toastTimer);
    if (ms !== 0) toastTimer = setTimeout(() => toast.classList.remove('show'), ms || 8000);
  }
  function hideGuide(persist) {
    guide.classList.remove('show');
    if (persist) {
      guideDismissed = true;
      try { chrome.storage.local.set({ edmsGuideDismissed: true }); } catch (e) { /* ignore */ }
    }
  }
  function hideArchiveGuide(persist) {
    archiveGuide.classList.remove('show');
    if (persist) {
      archiveGuideDismissed = true;
      try { chrome.storage.local.set({ edmsArchiveGuideDismissed: true }); } catch (e) { /* ignore */ }
    }
  }
  function setPanelOpen(open) {
    if (isArchiveMode && open) return;
    panel.classList.toggle('open', open);
    fab.setAttribute('aria-expanded', String(open));
    if (open) {
      fabUsedCount += 1;
      applyCalmMode();
      const shouldPersist = fabUsedCount >= 2;
      hideGuide(shouldPersist);
      try { chrome.storage.local.set({ edmsFabUsedCount: fabUsedCount }); } catch (e) { /* ignore */ }
    }
  }
  const isTainanEic = () => /\/SPEED30\/SUPERDESK\/SUPERDESK\/EIC/i.test(location.pathname) || !!document.getElementById('divDOCN');
  function showActiveGuideIfNeeded() {
    if (!storageLoaded || running || archiving || isTainanEic()) return;
    if (isArchiveMode) {
      guide.classList.remove('show');
      if (!archiveGuideDismissed) archiveGuide.classList.add('show');
    } else {
      archiveGuide.classList.remove('show');
      if (!guideDismissed && !panel.classList.contains('open')) guide.classList.add('show');
    }
  }
  // 依頁面是否出現「傳送歸檔」切換左下角模式：決行歸檔頁只顯示「一鍵歸檔」，主辦公文頁顯示「一鍵簽辦範本」
  function syncMode() {
    const nextArchive = hasArchiveMenu();
    if (nextArchive !== isArchiveMode) {
      isArchiveMode = nextArchive;
      modeSign.hidden = isArchiveMode;
      modeArchive.hidden = !isArchiveMode;
      if (isArchiveMode) {
        panel.classList.remove('open');
        fab.setAttribute('aria-expanded', 'false');
        guide.classList.remove('show');
      } else {
        archiveGuide.classList.remove('show');
      }
      showActiveGuideIfNeeded();
    }
  }
  // 熟手模式：用過 3 次以上自動降噪（關閉脈衝動畫、略微縮小）
  function applyCalmMode() {
    fab.classList.toggle('calm', fabUsedCount >= 3);
    archiveBtn.classList.toggle('calm', archiveUsedCount >= 3);
  }
  // 還沒看過引導的組長，進入頁面稍等選單就緒後自動浮出對應引導氣泡；按過「我知道了」或使用 2 次後不再干擾
  let tnClearShuoMing = false;
  let tnCountersignAutoSend = true;
  let tnDocDecided = false;
  let tnDocCountersign = false;
  function isTainanCountersignDoc() {
    for (const d of collectFrameDocs(window)) {
      const act = d.querySelector('#elmTree .cssManActive, .cssManActive');
      if (act) {
        const txt = (act.textContent || '').trim();
        if (/[（(]會辦[）)]/.test(txt)) return true;
        if (/[（(]承辦[）)]/.test(txt)) return false;
      }
    }
    if (tnDocCountersign) return true;
    for (const id of ['divOPN', 'divOPNV']) {
      const el = document.getElementById(id);
      if (el && getComputedStyle(el).display !== 'none') return true;
    }
    const opnFrame = document.querySelector('iframe[name="OpnForm"]');
    if (opnFrame && getComputedStyle(opnFrame).display !== 'none') return true;
    return false;
  }
  try {
    chrome.storage.local.get(['edmsGuideDismissed', 'edmsFabUsedCount', 'edmsArchiveGuideDismissed', 'edmsArchiveUsedCount', 'tnClearShuoMing', 'tnCountersignAutoSend', 'tnLastOpenedDoc']).then((r) => {
      guideDismissed = !!r.edmsGuideDismissed;
      fabUsedCount = Number(r.edmsFabUsedCount) || 0;
      archiveGuideDismissed = !!r.edmsArchiveGuideDismissed;
      archiveUsedCount = Number(r.edmsArchiveUsedCount) || 0;
      tnClearShuoMing = !!r.tnClearShuoMing;
      if (typeof r.tnCountersignAutoSend === 'boolean') tnCountersignAutoSend = r.tnCountersignAutoSend;
      const last = r.tnLastOpenedDoc;
      if (last && Date.now() - last.ts < 60 * 60 * 1000) {
        tnDocDecided = !!last.decided;
        tnDocCountersign = !!last.countersign;
      }
      storageLoaded = true;
      applyCalmMode();
      setTimeout(() => { syncMode(); showActiveGuideIfNeeded(); }, 350);
    });
    chrome.storage.onChanged.addListener((ch, area) => {
      if (area === 'local' && ch.tnLastOpenedDoc && ch.tnLastOpenedDoc.newValue) {
        tnDocDecided = !!ch.tnLastOpenedDoc.newValue.decided;
        tnDocCountersign = !!ch.tnLastOpenedDoc.newValue.countersign;
      }
    });
  } catch (e) {
    storageLoaded = true;
    setTimeout(() => { syncMode(); showActiveGuideIfNeeded(); }, 350);
  }

  // 範本、檔號來自每位組長自己的設定（讀完設定才畫；設定頁改了會即時更新）
  const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  function renderLists() {
    if (!globalThis.GW_CONFIGURED) {
      fabBadge.textContent = '待設定';
      fabBadge.classList.add('warn');
      $('.cls').innerHTML = '';
      $('.list').innerHTML = '<p class="note">還沒設定自己的擬辦範本和檔號。</p><button class="tpl gw-setup" type="button">⚙ 第一次使用：填寫我的設定</button><button class="tpl gw-email-here" type="button"><small>✉ 轉寄此件 Email（Alt+Shift+E）</small></button>';
      return;
    }
    fabBadge.textContent = '快速';
    fabBadge.classList.remove('warn');
    const subj = readSubjectHint();
    const rec = globalThis.GW_RECOMMEND_TEMPLATE ? globalThis.GW_RECOMMEND_TEMPLATE(T, subj) : null;
    const coTag = (t) => (globalThis.GW_CO_SUMMARY ? globalThis.GW_CO_SUMMARY(t) : (t.coUnit ? '＋會辦' + (t.coUnitParent || t.coUnit) : ''));
    $('.cls').innerHTML = C.map((c, i) => `<label><input type="radio" name="cls" value="${esc(c.cls)}" ${i === 0 ? 'checked' : ''}> ${esc(c.cls)} ${esc(c.name)}</label>`).join('');
    $('.list').innerHTML = (rec ? `<div class="rec-note">✨ 本機推薦「<b>${esc(rec.label)}</b>」（${esc(rec.reason)}）</div>` : '') +
      T.map((t, i) => `<button class="tpl${rec && rec.index === i ? ' rec' : ''}" type="button" data-i="${i}">${rec && rec.index === i ? '<span class="rec-pill">推薦</span>' : ''}${esc(t.label)}<small>內容：${esc(t.text.split('\n').join(' '))}｜${esc(t.level)}${esc(coTag(t))}</small></button>`).join('') +
      '<button class="tpl gw-email-here" type="button"><small>✉ 轉寄此件 Email（純本機・Alt+Shift+E）</small></button>' +
      '<button class="tpl gw-setup" type="button"><small>⚙ 修改我的範本與檔號</small></button>';
  }
  renderLists();
  (globalThis.GW_CONFIG_READY || Promise.resolve()).then(() => { renderLists(); renderTainanToolbar(); });
  globalThis.addEventListener('gw-config-changed', () => { renderLists(); renderTainanToolbar(); });
  fab.addEventListener('click', () => setPanelOpen(!panel.classList.contains('open')));
  $('.panel-x').addEventListener('click', () => setPanelOpen(false));
  $('.guide-sign .guide-x').addEventListener('click', () => hideGuide(true));
  $('.guide-sign .guide-ok').addEventListener('click', () => hideGuide(true));
  $('.guide-sign .guide-open').addEventListener('click', () => {
    hideGuide(true);
    setPanelOpen(true);
  });
  $('.guide-archive .guide-x').addEventListener('click', () => hideArchiveGuide(true));
  $('.guide-archive .guide-ok').addEventListener('click', () => hideArchiveGuide(true));
  $('.guide-archive .guide-open').addEventListener('click', () => {
    hideArchiveGuide(true);
    triggerArchiveNow();
  });
  archiveBtn.addEventListener('click', () => {
    archiveUsedCount += 1;
    applyCalmMode();
    hideArchiveGuide(archiveUsedCount >= 2);
    try { chrome.storage.local.set({ edmsArchiveUsedCount: archiveUsedCount }); } catch (e) { /* ignore */ }
    triggerArchiveNow();
  });
  document.addEventListener('click', (e) => {
    if (panel.classList.contains('open') && !e.composedPath().includes(host)) setPanelOpen(false);
  });
  function readSubjectHint() {
    try {
      const m = (document.body.innerText || '').match(/主\s*旨\s*[：:]\s*([^\n]{2,120})/);
      return m ? m[1].trim() : '';
    } catch (e) { return ''; }
  }
  let emailWaiter = null;
  function requestEmailFromEdms() {
    if (emailWaiter) return;
    panel.classList.remove('open');
    fab.setAttribute('aria-expanded', 'false');
    say('正在整理目前公文的 Email 轉寄草稿…', false, 0);
    window.postMessage({ type: 'GW_EXTRACT_EMAIL_INFO' }, '*');
    emailWaiter = setTimeout(() => { emailWaiter = null; say('⚠ 讀不到目前公文內容，請先確認公文已載入完成。', true, 6000); }, 4000);
  }
  function bumpStat(kind) {
    try {
      const d = new Date();
      const mk = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      chrome.storage.local.get('gwStats', (r) => {
        const cur = (r && r.gwStats && r.gwStats.month === mk) ? { ...r.gwStats } : { month: mk, sign: 0, archive: 0, post: 0, save: 0, email: 0 };
        cur[kind] = (Number(cur[kind]) || 0) + 1;
        chrome.storage.local.set({ gwStats: cur });
      });
    } catch (e) { /* ignore */ }
  }
  function isCtxInvalid(err) {
    try { if (!chrome || !chrome.runtime || !chrome.runtime.id) return true; } catch (e) { return true; }
    return /context invalidated|message port closed/i.test(String((err && err.message) || err || ''));
  }
  function sayReloadNeeded() {
    say('🔄 「公文自動填入」剛剛在背景自動更新到最新版囉！按下方按鈕重新整理這頁就能繼續使用～', true, 0, [
      { label: '🔄 立即重新整理', onClick: () => location.reload() },
    ]);
  }
  function openEdmsEmailModal(draft) {
    const old = shadow.querySelector('.email-back');
    if (old) old.remove();
    const groups = Array.isArray(globalThis.GW_EMAIL_GROUPS) ? globalThis.GW_EMAIL_GROUPS : [];
    const back = document.createElement('div');
    back.className = 'email-back';
    back.innerHTML = `<div class="email-card" role="dialog" aria-modal="true" aria-label="轉寄公文 Email 草稿">
      <div class="email-h"><span>✉ 轉寄公文 Email 草稿（純本機・零 AI）</span><button type="button" class="em-x" aria-label="關閉">✕</button></div>
      <div class="email-b">
        <div style="font-size:12.5px;color:#0f766e;margin-bottom:6px;">${draft.speedPrefix ? '<b>' + esc(draft.speedPrefix) + '</b> ' : ''}已從目前編輯畫面整理好主旨與說明（若需夾帶完整附件 PDF，也可回公文清單點「✉ 轉寄」）。</div>
        ${draft.skipped && draft.skipped.length ? `<div style="font-size:12px;color:#92400e;background:#fffbeb;border:1px solid #fde68a;border-radius:6px;padding:4px 8px;margin-bottom:8px;">已略過干擾檔：${esc(draft.skipped.join('、'))}</div>` : ''}
        <label><b>收件人（選填，可點群組帶入）</b><input type="text" class="em-to" placeholder="例：a@school.tyc.edu.tw, b@school.tyc.edu.tw"></label>
        ${groups.length ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin:-4px 0 8px;">${groups.map((g, gi) => `<button type="button" class="em-btn em-grp" data-gi="${gi}" style="border-color:#0f766e;color:#0f766e;background:#f0fdfa;padding:2px 9px;border-radius:999px;font-size:12px;">＋ ${esc(g.name)}</button>`).join('')}</div>` : ''}
        <label><b>信件主旨</b><input type="text" class="em-subj" value="${esc(draft.subject)}"></label>
        <b>信件內文預覽</b>
        <div class="email-prev">${esc(draft.plainBody)}</div>
        <div class="em-st" style="font-size:12.5px;color:#0f766e;margin-top:6px;"></div>
      </div>
      <div class="email-f">
        ${draft.calendar && draft.calendar.url ? `<button type="button" class="em-btn em-cal" title="加入 Google 日曆（${esc(draft.calendar.dateLabel || '')}）">📅 加入日曆</button>` : ''}
        <button type="button" class="em-btn em-copyid" title="複製「文號｜主旨」">📋 複製文號＋主旨</button>
        <button type="button" class="em-btn em-a11y" title="複製 AA/AAA 無障礙 HTML 原始碼">&lt;/&gt; 複製無障礙 HTML</button>
        <button type="button" class="em-btn em-copy">📋 複製內文</button>
        <button type="button" class="em-btn em-mailto">預設信箱開啟</button>
        <button type="button" class="em-btn pri em-gmail">開啟 Gmail 寫信</button>
      </div>
    </div>`;
    const prevActive = shadow.activeElement || document.activeElement;
    const close = () => {
      back.remove();
      if (prevActive && prevActive.focus) { try { prevActive.focus(); } catch (e) { /* ignore */ } }
    };
    back.querySelector('.em-x').addEventListener('click', close);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    back.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab') return;
      const list = [...back.querySelectorAll('button:not([disabled]), input:not([disabled])')].filter((x) => x.getClientRects().length);
      if (!list.length) return;
      const head = list[0];
      const tail = list[list.length - 1];
      if (e.shiftKey && shadow.activeElement === head) { e.preventDefault(); tail.focus(); }
      else if (!e.shiftKey && shadow.activeElement === tail) { e.preventDefault(); head.focus(); }
    });
    const st = back.querySelector('.em-st');
    const toIn = back.querySelector('.em-to');
    back.querySelectorAll('.em-grp').forEach((chip) => {
      chip.addEventListener('click', () => {
        const g = groups[Number(chip.dataset.gi)];
        if (!g) return;
        const cur = toIn.value.trim();
        toIn.value = cur ? `${cur}, ${g.to}` : g.to;
        st.textContent = `✓ 已加入群組「${g.name}」`;
      });
    });
    const copyIt = async () => {
      try {
        if (typeof ClipboardItem !== 'undefined' && navigator.clipboard && navigator.clipboard.write) {
          await navigator.clipboard.write([new ClipboardItem({
            'text/html': new Blob([draft.htmlBody || ''], { type: 'text/html' }),
            'text/plain': new Blob([draft.plainBody || ''], { type: 'text/plain' }),
          })]);
          return true;
        }
      } catch (e) { /* fallback */ }
      try { await navigator.clipboard.writeText(draft.plainBody || ''); return true; } catch (e) { return false; }
    };
    const buildUrls = () => {
      const to = toIn.value.trim();
      const su = back.querySelector('.em-subj').value.trim() || draft.subject;
      const body = draft.plainBody.length > 1500 ? draft.plainBody.slice(0, 1480) + '\n…（完整內容請按「複製內文」貼上）' : draft.plainBody;
      return {
        gmail: `https://mail.google.com/mail/?view=cm&fs=1${to ? '&to=' + encodeURIComponent(to) : ''}&su=${encodeURIComponent(su)}&body=${encodeURIComponent(body)}`,
        mailto: `mailto:${encodeURIComponent(to)}?subject=${encodeURIComponent(su)}&body=${encodeURIComponent(body)}`,
      };
    };
    const calBtn = back.querySelector('.em-cal');
    if (calBtn && draft.calendar && draft.calendar.url) {
      calBtn.addEventListener('click', () => {
        window.open(draft.calendar.url, '_blank', 'noopener');
        st.textContent = `✓ 已開啟 Google 日曆草稿（${draft.calendar.dateLabel}），確認後按「儲存」即可！`;
      });
    }
    back.querySelector('.em-copyid').addEventListener('click', async () => {
      const mNo = (draft.plainBody.match(/發文字號[：:]\s*([^\n]+)/) || [])[1] || pageDocNo();
      const txt = [mNo.trim(), back.querySelector('.em-subj').value.trim() || draft.subject].filter(Boolean).join('｜');
      try { await navigator.clipboard.writeText(txt); st.textContent = `✓ 已複製：${txt}`; }
      catch (e) { st.textContent = '⚠ 複製失敗'; }
    });
    back.querySelector('.em-a11y').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(draft.a11yHtml || draft.htmlBody || '');
        st.textContent = '✓ 已複製 AA/AAA 無障礙 HTML 原始碼！';
      } catch (e) { st.textContent = '⚠ 複製 HTML 失敗'; }
    });
    let emailStatCounted = false;
    const markEmailUsed = () => {
      if (emailStatCounted) return;
      emailStatCounted = true;
      bumpStat('email');
    };
    back.querySelector('.em-copy').addEventListener('click', async () => {
      const ok = await copyIt();
      if (ok) markEmailUsed();
      st.textContent = ok ? '✓ 已複製乾淨排版內文！' : '⚠ 複製失敗，請手動選取文字複製';
    });
    back.querySelector('.em-gmail').addEventListener('click', async () => {
      await copyIt();
      markEmailUsed();
      window.open(buildUrls().gmail, '_blank', 'noopener');
      st.textContent = '✓ 已開啟 Gmail 並預填主旨／內文（完整排版內文已複製）';
    });
    back.querySelector('.em-mailto').addEventListener('click', async () => {
      await copyIt();
      markEmailUsed();
      location.href = buildUrls().mailto;
    });
    shadow.appendChild(back);
    setTimeout(() => toIn.focus(), 20);
  }
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data || ev.data.type !== 'GW_EMAIL_INFO_RESULT') return;
    if (emailWaiter) { clearTimeout(emailWaiter); emailWaiter = null; }
    const info = ev.data.info || {};
    toast.classList.remove('show');
    try {
      chrome.runtime.sendMessage({
        type: 'GW_EMAIL_FROM_TEXT',
        meta: { docNo: pageDocNo(), agency: info.agency || '', date: info.date || '', speed: info.speed || '', subject: info.subject || readSubjectHint() },
        bodyText: info.bodyText || '',
        attachmentNames: info.attachmentNames || [],
      }, (res) => {
        if (chrome.runtime.lastError || !res || !res.ok) {
          if (isCtxInvalid(chrome.runtime.lastError)) sayReloadNeeded();
          else say('⚠ 整理轉寄草稿失敗，請稍後再試', true, 5000);
          return;
        }
        openEdmsEmailModal(res.draft);
      });
    } catch (e) {
      if (isCtxInvalid(e)) sayReloadNeeded();
      else say('⚠ 整理轉寄草稿失敗，請稍後再試', true, 5000);
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (panel.classList.contains('open')) setPanelOpen(false);
      const eb = shadow.querySelector('.email-back');
      if (eb) eb.remove();
    } else if (e.altKey && e.shiftKey && (e.key === 'E' || e.key === 'e')) {
      e.preventDefault();
      requestEmailFromEdms();
    }
  });
  shadow.addEventListener('click', (e) => {
    if (e.target.closest('.gw-email-here')) {
      requestEmailFromEdms();
      return;
    }
    if (e.target.closest('.gw-setup')) {
      try { chrome.runtime.sendMessage({ type: 'GW_OPEN_OPTIONS' }); } catch (err) { sayReloadNeeded(); }
      return;
    }
    const b = e.target.closest('.tpl');
    if (!b) return;
    const t = T[Number(b.dataset.i)];
    if (!t || !C.length) return;
    const cls = (shadow.querySelector('input[name=cls]:checked') || {}).value || C[0].cls;
    const c = C.find((x) => x.cls === cls) || C[0];
    panel.classList.remove('open');
    fab.setAttribute('aria-expanded', 'false');
    // 設定有問題就不開始填，直接帶到「我的設定」那一格
    const fix = globalThis.GW_CHECK_CO && globalThis.GW_CHECK_CO(t);
    if (fix) {
      openFix(fix);
      say(`⚠ ${fix.msg}（已開啟「⚙ 我的設定」並框出那一格）`, true, 0);
      return;
    }
    const autoSend = $('.auto').checked;
    try { chrome.storage.local.set({ signAutoSend: autoSend }); } catch (err) { /* ignore */ }
    run({ text: t.text, level: t.level, coUnit: t.coUnit || '', coUnitParent: t.coUnitParent || '', coUnits: t.coUnits || [], label: t.label, fileClass: c.cls, caseNo: c.caseNo, autoSend, allowDecisionSend: !!globalThis.GW_ALLOW_DECISION_SEND });
  });
  // 「自動傳送」預設打勾（使用者 2026-11-06 要求一次到位），記住上次的選擇
  try { chrome.storage.local.get('signAutoSend').then((r) => { $('.auto').checked = r.signAutoSend !== false; }); } catch (e) { $('.auto').checked = true; }

  // 監聽「檔號設定」視窗一鍵存入的請求
  window.addEventListener('message', async (ev) => {
    if (ev.source !== window || !ev.data || ev.data.type !== 'GW_GRAB_CLASS') return;
    const cls = String(ev.data.cls || '').trim();
    const name = String(ev.data.name || '').trim();
    const caseNo = String(ev.data.caseNo || '01').trim() || '01';
    if (!/^\d{1,6}$/.test(cls)) {
      window.postMessage({ type: 'GW_GRAB_CLASS_DONE', ok: false, msg: `分類號「${cls}」格式不正確` }, '*');
      return;
    }
    try {
      const r = await chrome.storage.local.get('gwConfig');
      const prev = r && r.gwConfig;
      const baseClasses = (prev && Array.isArray(prev.classes) ? prev.classes : []).map((c) => ({ ...c }));
      const idx = baseClasses.findIndex((c) => String(c.cls || '').trim() === cls);
      const isUpdate = idx >= 0;
      if (isUpdate) baseClasses[idx] = { cls, name: name || baseClasses[idx].name || '', caseNo };
      else baseClasses.push({ cls, name, caseNo });
      const defTpls = (globalThis.GW_SUGGESTED_TEMPLATES || globalThis.GW_SIGN_TEMPLATES || []).map((t) => ({ ...t }));
      const nextCfg = {
        version: 1,
        office: (prev && prev.office) || '',
        title: (prev && prev.title) || '',
        createUrl: (prev && prev.createUrl) || '',
        appendFileType: !!(prev && prev.appendFileType),
        includeDocNoInMain: !!(prev && prev.includeDocNoInMain),
        uiButtons: prev && prev.uiButtons ? prev.uiButtons : undefined,
        emailGroups: prev && Array.isArray(prev.emailGroups) ? prev.emailGroups : undefined,
        allowDecisionSend: !!(prev && prev.allowDecisionSend),
        classes: baseClasses,
        templates: (prev && Array.isArray(prev.templates) && prev.templates.length) ? prev.templates : defTpls,
        updatedAt: new Date().toISOString(),
      };
      await chrome.storage.local.set({ gwConfig: nextCfg });
      const label = `${cls}${name ? ' ' + name : ''}（案次 ${caseNo}）`;
      const msg = isUpdate ? `已更新「${label}」到我的設定！` : `已新增「${label}」到我的設定！`;
      say(`✓ ${msg}`, false, 6000);
      window.postMessage({ type: 'GW_GRAB_CLASS_DONE', ok: true, msg }, '*');
    } catch (e) {
      const msg = '儲存失敗，請重新整理頁面再試';
      say(`⚠ ${msg}`, true, 6000);
      window.postMessage({ type: 'GW_GRAB_CLASS_DONE', ok: false, msg }, '*');
    }
  });

  // 頁面要求「真人點擊」確定時才用：只在擴充功能自己啟動的歸檔／自動傳送工作中、每次工作只准一次
  let clickAllowed = false;

  // ---------- 叫頁面世界的 edms-main.js 動手 ----------
  let signSending = false; // 這次簽辦要自動傳送：允許代按一次「確定」
  let jobDocNo = ''; // 送出後畫面會變成空白首頁、讀不到文號，所以開工時先記下來
  let jobLabel = ''; // 出錯時要告訴設定頁是哪一個範本
  function openFix(fix) {
    try { chrome.runtime.sendMessage({ type: 'GW_OPEN_OPTIONS', fix }); } catch (e) { /* 擴充功能剛更新 */ }
  }
  function run(job) {
    if (running) return;
    running = true;
    hideGuide(false);
    jobLabel = job.label || '';
    jobDocNo = job.docNo || pageDocNo();
    signSending = !!job.autoSend;
    if (signSending) {
      clickAllowed = true;
      // 第一次存檔若讓頁面重新載入，載入後接著傳送（2 分鐘內、同文號才算）
      try { chrome.storage.local.set({ pendingSendOnly: { docNo: jobDocNo, ts: Date.now(), label: job.label } }); } catch (e) { /* ignore */ }
    }
    say(job.sendOnly ? '便簽已存檔，接著自動傳送…' : `填入中：${job.label}（檔號 ${job.fileClass}/${job.caseNo}、${job.level}）${job.autoSend ? '，填好後自動傳送' : ''}…`, false, 0);
    window.postMessage({ type: 'GW_SIGN_FILL', job }, '*');
  }
  // 針對不同卡關點給各校組長聽得懂的「原因＋下一步怎麼做」指引與快速救援按鈕
  function buildHelpHint(rawMsg, steps) {
    const m = String(rawMsg || '');
    if (/分類號未立案|306/.test(m)) {
      return '\n👉 怎麼解決：點下方按鈕打開「我的設定」，照貴校以前辦過公文右上角的「分類號／案次號」修改後儲存即可';
    }
    if (/便簽沒有開出來|找不到右下角的「簽」/.test(m)) {
      return '\n👉 怎麼確認：1. 確認這份在「主辦公文」分頁（受會／決行公文不走簽辦）　2. 可先手動點一下右下角「簽」或按「切換到簽辦面板」再試一次';
    }
    if (/沒有出現「傳送」/.test(m)) {
      return '\n👉 接下來：便簽檔號與內容都已幫您填好！請點開左側或下方「便簽」畫面看有無系統提示窗（常見為該校檔號未立案），或直接按上方「儲存」→「傳送」即可完成';
    }
    if (/PIN 碼/.test(m)) {
      return '\n👉 安全提醒：外掛不讀取也不會儲存密碼，請直接在視窗裡輸入自然人憑證 PIN 碼再按「確定」就完成了';
    }
    if (steps && steps.length >= 4) {
      return '\n👉 便簽內容已經先幫您填好，確認無誤後可手動完成最後傳送';
    }
    return '';
  }
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data || ev.data.type !== 'GW_SIGN_DONE') return;
    running = false;
    signSending = false;
    clickAllowed = false;
    try { chrome.storage.local.remove('pendingSendOnly'); } catch (e) { /* ignore */ }
    const isTnOk = ev.data.ok && isTainanEic() && !ev.data.steps.includes('傳送');
    const msg = ev.data.ok
      ? isTnOk
        ? `✓ 已填好${ev.data.steps.includes('檔號') ? '分類號與' : ''}擬辦內容，請確認後決定是否傳送下一關。`
        : ev.data.steps.includes('傳送')
          ? `✓ 已填好便簽並送出（${ev.data.msg}）。`
          : (ev.data.steps.includes('會辦單位')
            ? '✓ 已填好便簽：檔號、決行層級、內容、會辦單位（設定會辦時公文系統已自動存成草稿，尚未傳送）。請檢查內容，有改再按「儲存」，最後自己按「傳送」。'
            : '✓ 已填好便簽：檔號、決行層級、內容。請檢查後自己按「儲存」與「傳送」。')
      : `✗ 自動${ev.data.steps.includes('內容') ? '傳送' : '填入'}停在「${(ev.data.steps.includes('內容') ? '傳送' : ['便簽', '檔號', '決行層級', '內容', '會辦單位'][ev.data.steps.length]) || ''}」：${ev.data.msg}（已完成：${ev.data.steps.join('、') || '無'}）`;
    // 是設定填錯造成的：直接打開「我的設定」停在那一格
    const fix = !ev.data.ok && ev.data.fix;
    if (fix) openFix({ ...fix, tpl: jobLabel });
    const help = ev.data.ok ? '' : buildHelpHint(ev.data.msg, ev.data.steps);
    const actions = ev.data.ok
      ? (isTnOk ? [
        {
          label: '🚀 傳送下一關', pri: true, onClick: () => {
            say('正在觸發傳送下一關…', false, 0);
            window.postMessage({ type: 'GW_TN_SEND_NEXT' }, '*');
          }
        },
        { label: '稍後自己送', onClick: () => toast.classList.remove('show') },
      ] : null)
      : [
        { label: '⚙ 修改我的檔號／範本', onClick: () => openFix(fix ? { ...fix, tpl: jobLabel } : { field: 'cls', msg: '請核對貴校已立案的分類號與案次號' }) },
        { label: '✍ 重開簽辦面板', onClick: () => { toast.classList.remove('show'); setPanelOpen(true); } },
        { label: '💬 回報／許願', onClick: () => window.open('https://cagoooo.github.io/Akai/wish/', '_blank', 'noopener,noreferrer') },
      ];
    say(fix ? `${msg}（已自動打開「⚙ 我的設定」）${help}` : `${msg}${help}`, !ev.data.ok, ev.data.ok ? (isTnOk ? 0 : 12000) : 0, actions); // 台南填完留著等選擇是否傳送下一關
    for (const d of collectFrameDocs(window)) {
      const tbMsg = d.getElementById('gw-tn-tb-msg');
      if (tbMsg) {
        tbMsg.textContent = ev.data.ok ? '✓ 已寫入擬辦' : `⚠ ${ev.data.msg}`;
        tbMsg.style.color = ev.data.ok ? '#15803d' : '#b91c1c';
      }
      const hdnStatus = d.getElementById('gw-tn-hdn-msg');
      if (hdnStatus) {
        hdnStatus.classList.toggle('err', !ev.data.ok);
        hdnStatus.textContent = ev.data.ok ? '✓ 已寫入' : `⚠ ${ev.data.msg}`;
      }
    }
    // 清單那一列也顯示結果（公文系統視窗切回來就看得到）
    const sent = !!(ev.data.ok && ev.data.steps.includes('傳送'));
    if (ev.data.ok) bumpStat('sign');
    try { chrome.storage.local.set({ lastSign: { docNo: jobDocNo || pageDocNo(), ok: !!ev.data.ok, sent, msg, ts: Date.now() } }); } catch (e) { /* ignore */ }
    if (sent) closeEditorSoon();
  });

  window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data) return;
    if (ev.data.type === 'GW_TN_SEND_NEXT_STEP') {
      say(`⏳ ${ev.data.msg || '請確認後按「確定」，小幫手等待中…'}`, false, 0);
      return;
    }
    if (ev.data.type === 'GW_TN_COUNTERSIGN_DONE') {
      if (ev.data.ok) {
        if (ev.data.askSend) {
          say(`✓ ${ev.data.msg || '已填入會辦意見'}`, false, 0, [
            {
              label: '🚀 傳送下一關', pri: true, onClick: () => {
                say('正在觸發傳送下一關…', false, 0);
                window.postMessage({ type: 'GW_TN_SEND_NEXT' }, '*');
              },
            },
            { label: '稍後自己送', onClick: () => toast.classList.remove('show') },
          ]);
        } else {
          say(`✓ ${ev.data.msg || '已填入會辦意見並觸發傳送下一關'}`, false, 8000);
        }
      } else {
        say(`⚠ ${ev.data.msg || '填入會辦意見失敗'}`, true, 0);
      }
      return;
    }
    if (ev.data.type !== 'GW_TN_SEND_NEXT_DONE') return;
    if (ev.data.ok) say(`✓ ${ev.data.msg || '已觸發傳送下一關'}`, false, 6000);
    else say(`⚠ ${ev.data.msg || '找不到傳送下一關按鈕，請手動點擊上方傳送'}`, true, 0);
  });

  // ---------- 從公文系統清單送來的工作 ----------
  // 左上角「文號1150007509」；只看可見的短文字元素，不受頁面其他文字影響
  const pageDocNo = () => {
    for (const el of document.querySelectorAll('span, div, td, a, label')) {
      if (el.children.length) continue;
      const m = (el.textContent || '').trim().match(/^文號\s*(\d{10})/);
      if (m && el.getClientRects().length) return m[1];
    }
    return '';
  };
  let checking = false;
  async function tryPending() {
    if (checking || running) return;
    checking = true;
    try {
      const { pendingSign: job, pendingSendOnly: so } = await chrome.storage.local.get(['pendingSign', 'pendingSendOnly']);
      if (!job && so) {
        if (Date.now() - so.ts > 2 * 60 * 1000) { await chrome.storage.local.remove('pendingSendOnly'); return; }
        if (pageDocNo() !== so.docNo) return;
        await chrome.storage.local.remove('pendingSendOnly');
        run({ docNo: so.docNo, label: so.label || '傳送', autoSend: true, sendOnly: true, fileClass: '', caseNo: '', level: '' });
        return;
      }
      if (!job) return;
      if (Date.now() - job.ts > MAX_AGE) { await chrome.storage.local.remove('pendingSign'); return; }
      const no = pageDocNo();
      if (!no || no !== job.docNo) return; // 還在載入別份公文
      await chrome.storage.local.remove('pendingSign');
      run(job);
    } catch (e) { /* 擴充功能剛更新 */ } finally { checking = false; }
  }
  try { chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.pendingSign && ch.pendingSign.newValue) tryPending(); }); } catch (e) { /* ignore */ }
  setInterval(tryPending, 1000);

  // ---------- 決行公文「🗄 歸檔」：公文製作在決行模式（有「傳送歸檔」）才切換成一鍵歸檔流程 ----------
  const hasArchiveMenu = () => [...document.querySelectorAll('a, span, div, li')]
    .some((e) => e.children.length <= 1 && e.textContent.trim() === '傳送歸檔' && e.getClientRects().length);
  function triggerArchiveNow(docNoOverride) {
    if (archiving) return;
    if (!hasArchiveMenu()) {
      say('目前頁面沒有「傳送歸檔」功能，請確認這份公文是否已在決行模式。', true, 8000);
      return;
    }
    archiving = true;
    hideGuide(false);
    hideArchiveGuide(false);
    archiveBtn.disabled = true;
    archiveText.textContent = '歸檔中…';
    const docNo = docNoOverride || pageDocNo();
    jobDocNo = docNo;
    say(`歸檔中${docNo ? '：' + docNo : ''}（存查歸檔 → 檔管人員）…`, false, 0);
    clickAllowed = true;
    window.postMessage({ type: 'GW_ARCHIVE', docNo }, '*');
  }
  async function tryArchive() {
    syncMode();
    if (archiving) return;
    try {
      const { pendingArchive: job } = await chrome.storage.local.get('pendingArchive');
      if (!job) return;
      if (Date.now() - job.ts > MAX_AGE) { await chrome.storage.local.remove('pendingArchive'); return; }
      if (pageDocNo() !== job.docNo || !hasArchiveMenu()) return;
      await chrome.storage.local.remove('pendingArchive');
      triggerArchiveNow(job.docNo);
    } catch (e) { /* 擴充功能剛更新 */ }
  }
  window.addEventListener('message', (ev) => {
    if (ev.source === window && ev.data && ev.data.type === 'GW_ARCHIVE_ASK') say(ev.data.msg, false, 0);
  });
  // 頁面要求「真人點擊」確定：只在擴充功能自己啟動的歸檔工作進行中、且每次工作只准一次
  window.addEventListener('message', async (ev) => {
    if (ev.source !== window || !ev.data || ev.data.type !== 'GW_TRUSTED_CLICK') return;
    let res;
    if (!(archiving || signSending) || !clickAllowed) res = { ok: false, error: '不是擴充功能啟動的歸檔或傳送，不代按' };
    else {
      clickAllowed = false;
      try { res = await chrome.runtime.sendMessage({ type: 'GW_TRUSTED_CLICK', x: ev.data.x, y: ev.data.y }); }
      catch (e) { res = { ok: false, error: String(e && e.message || e) }; }
    }
    window.postMessage({ type: 'GW_TRUSTED_CLICK_RESULT', ok: !!(res && res.ok), error: res && res.error || '' }, '*');
  });
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data || ev.data.type !== 'GW_ARCHIVE_DONE') return;
    archiving = false;
    archiveBtn.disabled = false;
    archiveText.textContent = '一鍵歸檔';
    const msg = ev.data.ok
      ? '✓ 已送出存查歸檔（檔管人員）。公文系統清單重新整理後，這份會從決行公文消失。'
      : `✗ 歸檔沒有完成：${ev.data.msg}`;
    say(msg, !ev.data.ok, ev.data.ok ? 12000 : 0);
    try { chrome.storage.local.set({ lastArchive: { docNo: jobDocNo || pageDocNo(), ok: !!ev.data.ok, msg, ts: Date.now() } }); } catch (e) { /* ignore */ }
    if (ev.data.ok) { bumpStat('archive'); closeEditorSoon(); }
  });
  setInterval(tryArchive, 1000);

  // 自動送出成功後關掉公文製作視窗（使用者 2026-11-06 要求）：只關公文系統開出來的彈出視窗（名稱 EDMS_Frame），
  // 自己在分頁開的不關；等 2.5 秒讓結果訊息看得到、清單那一列先收到結果
  function closeEditorSoon() {
    if (window.name !== 'EDMS_Frame' && !window.opener) return;
    setTimeout(() => {
      try { chrome.runtime.sendMessage({ type: 'GW_CLOSE_EDITOR' }); } catch (e) { try { window.close(); } catch (e2) { /* ignore */ } }
    }, 2500);
  }

  function collectFrameDocs(w = window, out = []) {
    try { if (w.document) out.push(w.document); } catch (e) { /* 跨網域略過 */ }
    for (let i = 0; i < w.frames.length; i++) collectFrameDocs(w.frames[i], out);
    return out;
  }
  function renderTainanToolbar() {
    for (const d of collectFrameDocs(window)) {
      const box = d.getElementById('gw-tn-toolbar-btns');
      if (!box) continue;
      const list = globalThis.GW_SIGN_TEMPLATES || [];
      const rec = globalThis.GW_RECOMMEND_TEMPLATE ? globalThis.GW_RECOMMEND_TEMPLATE(list, readSubjectHint()) : null;
      box.textContent = '';
      list.forEach((t, i) => {
        const b = d.createElement('button');
        b.type = 'button';
        b.className = 'gw-tb-btn' + (rec && rec.index === i ? ' rec' : '');
        b.textContent = (rec && rec.index === i ? '★ ' : '') + t.label;
        b.title = t.text || t.label;
        b.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          const tbMsg = d.getElementById('gw-tn-tb-msg');
          if (tbMsg) { tbMsg.textContent = '填入中…'; tbMsg.style.color = '#14532d'; }
          const defCls = (globalThis.GW_FILE_CLASSES && globalThis.GW_FILE_CLASSES[0]) || { cls: '', caseNo: '01' };
          run({ docNo: pageDocNo(), label: t.label, text: t.text, level: t.level, fileClass: defCls.cls || '', caseNo: defCls.caseNo || '01', autoSend: false, clearShuoMing: tnClearShuoMing });
        });
        box.appendChild(b);
      });
    }
  }
  function isTainanCreateDraft() {
    try {
      const el = document.getElementById('tempStorage');
      if (!el) return false;
      const outer = JSON.parse(el.textContent || '{}');
      const data = JSON.parse(outer.data || '{}');
      if (data.OperateType && data.OperateType.CreateDraft) return true;
      if (data.EditorKeyInfo && !data.EditorKeyInfo.DocNumber) return true;
    } catch (e) { /* ignore */ }
    return false;
  }
  function isNewDocTemplateContext(d) {
    if (isTainanCreateDraft()) return true;
    try {
      for (const docItem of [d, document]) {
        if (!docItem) continue;
        if (/公文橫書範本/.test(docItem.title || '')) return true;
        for (const el of docItem.querySelectorAll('.k-window-title, .ui-dialog-title, .modal-title, h1, h2, h3, .title')) {
          if (/公文橫書範本/.test(el.textContent || '')) return true;
        }
      }
    } catch (e) { /* ignore */ }
    return false;
  }
  function mountTainanCreateHdnBtn() {
    for (const d of collectFrameDocs(window)) {
      if (isNewDocTemplateContext(d)) continue;
      const hdnBox = d.getElementById('elmCreateHdn');
      if (!hdnBox) continue;
      // 只要偵測到台南 DocNet 畫面就隱藏左下角飄浮按鈕
      const floatWrap = $('.wrap');
      if (floatWrap) floatWrap.hidden = true;
      if (d.getElementById('gw-tn-hdn-btn')) continue;
      const topWrap = d.createElement('div');
      topWrap.id = 'gw-tn-topbar';
      topWrap.className = 'floatL';
      topWrap.style.cssText = 'padding-left:6px;display:inline-flex;align-items:center;';
      const btn = d.createElement('input');
      btn.type = 'button';
      btn.id = 'gw-tn-hdn-btn';
      btn.className = 'ModeBtn';
      btn.value = '⚡ 公文小幫手 ▾';
      btn.title = '開啟公文小幫手（一鍵簽辦、傳校網公告、轉寄 Email）';
      btn.style.cssText = 'background:#167942;color:#fff;border:1px solid #14532d;margin-left:4px;cursor:pointer;';
      const status = d.createElement('span');
      status.id = 'gw-tn-hdn-msg';
      if (!d.getElementById('gw-tn-topbar-style')) {
        const st = d.createElement('style');
        st.id = 'gw-tn-topbar-style';
        st.textContent = `
          #gw-tn-hdn-msg { margin-left: 8px; padding: 2px 10px; border-radius: 999px; font: 700 12px/1.4 "Microsoft JhengHei", sans-serif;
            background: rgba(240, 253, 244, .95); color: #166534; border: 1px solid #86efac; box-shadow: 0 1px 3px rgba(0,0,0,.15); white-space: nowrap; }
          #gw-tn-hdn-msg:empty { display: none; }
          #gw-tn-hdn-msg.err { background: #fef2f2; color: #b91c1c; border-color: #fca5a5; }
        `;
        (d.head || d.documentElement).appendChild(st);
      }
      const setHdnStatus = (txt, isErr = false) => {
        status.classList.toggle('err', !!isErr);
        status.textContent = txt || '';
      };
      let menu = null;
      let subMenu = null;
      const closeSub = () => { if (subMenu) { subMenu.remove(); subMenu = null; } };
      const closeMenu = () => { closeSub(); if (menu) { menu.remove(); menu = null; } };
      d.addEventListener('click', (ev) => {
        const inMenu = menu && menu.contains(ev.target);
        const inSub = subMenu && subMenu.contains(ev.target);
        if (!inMenu && !inSub && ev.target !== btn) closeMenu();
      });
      const menuItemCss = 'display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;text-align:left;margin:0 0 4px;padding:6px 10px;border:1px solid #e2e8f0;background:#f8fafc;border-radius:5px;cursor:pointer;font:600 13px/1.4 "Microsoft JhengHei",sans-serif;color:#1e293b;';
      btn.addEventListener('click', (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        if (menu) { closeMenu(); return; }
        menu = d.createElement('div');
        menu.id = 'gw-tn-hdn-menu';
        menu.style.cssText = 'position:fixed;z-index:2147483000;min-width:210px;background:#fff;border:2px solid #167942;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.22);padding:6px;font:13px/1.45 "Microsoft JhengHei",sans-serif;color:#1c2a21;text-align:left;';
        const r = btn.getBoundingClientRect();
        menu.style.left = Math.max(4, r.left) + 'px';
        menu.style.top = (r.bottom + 4) + 'px';

        // 第一層選單 1：✍ 一鍵簽辦 ▸（已決行或會辦中公文停用）
        const signItem = d.createElement('button');
        signItem.type = 'button';
        const isCountersign = isTainanCountersignDoc();
        if (tnDocDecided || isCountersign) {
          signItem.disabled = true;
          signItem.style.cssText = menuItemCss + 'opacity:.55;cursor:not-allowed;color:#64748b;background:#f1f5f9;';
          signItem.innerHTML = `<span>✍ 一鍵簽辦（${tnDocDecided ? '已決行' : '會辦中'}）</span>`;
        } else {
          signItem.style.cssText = menuItemCss + 'border-color:#bbf7d0;background:#f0fdf4;color:#14532d;';
          signItem.innerHTML = '<span>✍ 一鍵簽辦</span><span style="font-size:11px;opacity:.8;">▸</span>';
          const openSignSub = () => {
            closeSub();
            subMenu = d.createElement('div');
            subMenu.id = 'gw-tn-hdn-submenu';
            subMenu.style.cssText = 'position:fixed;z-index:2147483001;min-width:240px;max-width:320px;max-height:70vh;overflow-y:auto;background:#fff;border:2px solid #167942;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.25);padding:6px;font:13px/1.45 "Microsoft JhengHei",sans-serif;color:#1c2a21;text-align:left;';
            const sr = signItem.getBoundingClientRect();
            const winW = d.defaultView ? d.defaultView.innerWidth : window.innerWidth;
            const left = sr.right + 250 > winW ? Math.max(4, sr.left - 248) : sr.right + 4;
            subMenu.style.left = left + 'px';
            subMenu.style.top = Math.max(4, sr.top) + 'px';
            const subChkWrap = d.createElement('label');
            subChkWrap.style.cssText = 'display:flex;align-items:center;gap:6px;padding:4px 6px 6px;margin-bottom:5px;border-bottom:1px solid #e2e8f0;font-size:12.5px;font-weight:700;color:#14532d;cursor:pointer;user-select:none;';
            const subChk = d.createElement('input');
            subChk.type = 'checkbox';
            subChk.checked = tnClearShuoMing;
            subChk.addEventListener('click', (e2) => e2.stopPropagation());
            subChk.addEventListener('change', () => {
              tnClearShuoMing = subChk.checked;
              try { chrome.storage.local.set({ tnClearShuoMing }); } catch (err) { /* ignore */ }
              for (const fd of collectFrameDocs(window)) {
                const tbChk = fd.getElementById('gw-tn-clear-sm');
                if (tbChk) tbChk.checked = tnClearShuoMing;
              }
            });
            subChkWrap.addEventListener('click', (e2) => e2.stopPropagation());
            subChkWrap.append(subChk, d.createTextNode('清除說明段（從第一行加入擬辦：）'));
            subMenu.appendChild(subChkWrap);
            const list = globalThis.GW_SIGN_TEMPLATES || [];
            const rec = globalThis.GW_RECOMMEND_TEMPLATE ? globalThis.GW_RECOMMEND_TEMPLATE(list, readSubjectHint()) : null;
            if (!list.length) {
              const empty = d.createElement('div');
              empty.style.cssText = 'padding:6px 8px;color:#475569;font-size:12.5px;';
              empty.textContent = '尚未設定範本，請點下方「⚙ 設定範本」';
              subMenu.appendChild(empty);
            } else {
              list.forEach((t, i) => {
                const item = d.createElement('button');
                item.type = 'button';
                item.style.cssText = 'display:block;width:100%;text-align:left;margin:0 0 4px;padding:5px 8px;border:1px solid '
                  + (rec && rec.index === i ? '#eab308;background:#fefce8' : '#bbf7d0;background:#f0fdf4')
                  + ';border-radius:5px;cursor:pointer;font:inherit;color:#14532d;';
                item.textContent = (rec && rec.index === i ? '★ ' : '') + t.label;
                item.title = t.text || t.label;
                item.addEventListener('click', (e2) => {
                  e2.preventDefault();
                  e2.stopPropagation();
                  closeMenu();
                  setHdnStatus('進入簡易簽辦並填入中…');
                  const defCls = (globalThis.GW_FILE_CLASSES && globalThis.GW_FILE_CLASSES[0]) || { cls: '', caseNo: '01' };
                  run({ docNo: pageDocNo(), label: t.label, text: t.text, level: t.level, fileClass: defCls.cls || '', caseNo: defCls.caseNo || '01', autoSend: false, clearShuoMing: tnClearShuoMing });
                });
                subMenu.appendChild(item);
              });
            }
            const setupSub = d.createElement('button');
            setupSub.type = 'button';
            setupSub.style.cssText = 'display:block;width:100%;text-align:left;margin-top:2px;padding:4px 8px;border:1px solid #cbd5e1;background:#f8fafc;border-radius:5px;cursor:pointer;font:12px/1.4 "Microsoft JhengHei",sans-serif;color:#334155;';
            setupSub.textContent = '⚙ 修改簽辦範本';
            setupSub.addEventListener('click', (e2) => {
              e2.stopPropagation();
              closeMenu();
              try { chrome.runtime.sendMessage({ type: 'GW_OPEN_OPTIONS' }); } catch (err) { /* ignore */ }
            });
            subMenu.appendChild(setupSub);
            d.body.appendChild(subMenu);
          };
          signItem.addEventListener('mouseenter', openSignSub);
          signItem.addEventListener('click', (e2) => {
            e2.preventDefault();
            e2.stopPropagation();
            if (subMenu) closeSub(); else openSignSub();
          });
        }
        menu.appendChild(signItem);

        // 第一層選單 1.5：🤝 一鍵會辦 ▸（僅會辦狀態啟用）
        const csItem = d.createElement('button');
        csItem.type = 'button';
        if (!isCountersign) {
          csItem.disabled = true;
          csItem.style.cssText = menuItemCss + 'opacity:.55;cursor:not-allowed;color:#64748b;background:#f1f5f9;';
          csItem.innerHTML = '<span>🤝 一鍵會辦（非會辦）</span>';
        } else {
          csItem.style.cssText = menuItemCss + 'border-color:#c4b5fd;background:#f5f3ff;color:#5b21b6;';
          csItem.innerHTML = '<span>🤝 一鍵會辦</span><span style="font-size:11px;opacity:.8;">▸</span>';
          const openCsSub = () => {
            closeSub();
            subMenu = d.createElement('div');
            subMenu.id = 'gw-tn-hdn-submenu';
            subMenu.style.cssText = 'position:fixed;z-index:2147483001;min-width:240px;max-width:320px;max-height:70vh;overflow-y:auto;background:#fff;border:2px solid #6d28d9;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.25);padding:6px;font:13px/1.45 "Microsoft JhengHei",sans-serif;color:#1e1b4b;text-align:left;';
            const sr = csItem.getBoundingClientRect();
            const winW = d.defaultView ? d.defaultView.innerWidth : window.innerWidth;
            const left = sr.right + 250 > winW ? Math.max(4, sr.left - 248) : sr.right + 4;
            subMenu.style.left = left + 'px';
            subMenu.style.top = Math.max(4, sr.top) + 'px';

            const autoWrap = d.createElement('label');
            autoWrap.style.cssText = 'display:flex;align-items:center;gap:6px;padding:4px 6px 6px;margin-bottom:5px;border-bottom:1px solid #e2e8f0;font-size:12.5px;font-weight:700;color:#5b21b6;cursor:pointer;user-select:none;';
            const autoChk = d.createElement('input');
            autoChk.type = 'checkbox';
            autoChk.checked = tnCountersignAutoSend;
            autoChk.addEventListener('click', (e2) => e2.stopPropagation());
            autoChk.addEventListener('change', () => {
              tnCountersignAutoSend = autoChk.checked;
              try { chrome.storage.local.set({ tnCountersignAutoSend }); } catch (err) { /* ignore */ }
            });
            autoWrap.addEventListener('click', (e2) => e2.stopPropagation());
            autoWrap.append(autoChk, d.createTextNode('填入後自動傳送下一關'));
            subMenu.appendChild(autoWrap);

            const csList = globalThis.GW_COUNTERSIGN_TEMPLATES || [];
            if (!csList.length) {
              const empty = d.createElement('div');
              empty.style.cssText = 'padding:6px 8px;color:#475569;font-size:12.5px;';
              empty.textContent = '尚未設定會辦文字，請點下方「⚙ 修改會辦範本」';
              subMenu.appendChild(empty);
            } else {
              csList.forEach((t) => {
                const item = d.createElement('button');
                item.type = 'button';
                item.textContent = t.label;
                item.title = t.text;
                item.style.cssText = 'display:block;width:100%;text-align:left;margin:0 0 4px;padding:5px 8px;border:1px solid #ddd6fe;background:#f5f3ff;border-radius:5px;cursor:pointer;font:inherit;color:#4c1d95;';
                item.addEventListener('mouseenter', () => { item.style.background = '#ede9fe'; });
                item.addEventListener('mouseleave', () => { item.style.background = '#f5f3ff'; });
                item.addEventListener('click', (e2) => {
                  e2.preventDefault();
                  e2.stopPropagation();
                  closeMenu();
                  say(`正在填入會辦意見「${t.label}」…`, false, 0);
                  window.postMessage({ type: 'GW_TN_COUNTERSIGN_FILL', text: t.text, autoSend: tnCountersignAutoSend }, '*');
                });
                subMenu.appendChild(item);
              });
            }
            const setupBtn = d.createElement('button');
            setupBtn.type = 'button';
            setupBtn.textContent = '⚙ 修改會辦範本';
            setupBtn.style.cssText = 'display:block;width:100%;text-align:left;margin:4px 0 0;padding:5px 8px;border:1px solid #cbd5e1;background:#f8fafc;border-radius:5px;cursor:pointer;font:12px/1.3 "Microsoft JhengHei",sans-serif;color:#334155;';
            setupBtn.addEventListener('click', (e2) => {
              e2.preventDefault();
              e2.stopPropagation();
              closeMenu();
              openOptions(null);
            });
            subMenu.appendChild(setupBtn);
            d.body.appendChild(subMenu);
          };
          csItem.addEventListener('mouseenter', openCsSub);
          csItem.addEventListener('click', (e2) => {
            e2.preventDefault();
            e2.stopPropagation();
            if (subMenu) closeSub(); else openCsSub();
          });
        }
        menu.appendChild(csItem);

        const toB64 = (u8) => {
          let s = '';
          for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
          return btoa(s);
        };
        const mimeOf = (name) => (/\.pdf$/i.test(name) ? 'application/pdf'
          : /\.odt$/i.test(name) ? 'application/vnd.oasis.opendocument.text'
            : /\.ods$/i.test(name) ? 'application/vnd.oasis.opendocument.spreadsheet'
              : /\.docx$/i.test(name) ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                : /\.xlsx$/i.test(name) ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
                  : 'application/octet-stream');
        const fetchEicFiles = async () => {
          const id = (crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now() + Math.random());
          let lastOpened = null;
          try {
            const st = await chrome.storage.local.get('tnLastOpenedDoc');
            if (st && st.tnLastOpenedDoc && Date.now() - st.tnLastOpenedDoc.ts < 60 * 60 * 1000) {
              lastOpened = st.tnLastOpenedDoc;
            }
          } catch (e) { /* ignore */ }
          const res = await new Promise((resolve, reject) => {
            const timer = setTimeout(() => {
              window.removeEventListener('message', onDone);
              reject(new Error('讀取公文檔案逾時，請稍後再試'));
            }, 35000);
            function onDone(ev) {
              if (ev.origin !== location.origin || !ev.data || ev.data.type !== 'GW_TN_EIC_FETCH_DONE' || ev.data.id !== id) return;
              clearTimeout(timer);
              window.removeEventListener('message', onDone);
              if (ev.data.ok) resolve(ev.data);
              else reject(new Error(ev.data.error || '讀取公文檔案失敗'));
            }
            window.addEventListener('message', onDone);
            window.postMessage({ type: 'GW_TN_EIC_FETCH', id, docNo: (lastOpened && lastOpened.docNo) || pageDocNo() }, '*');
          });
          const docNo = res.docNo || (lastOpened && lastOpened.docNo) || pageDocNo();
          const meta = {
            docNo,
            subject: readSubjectHint() || (lastOpened && lastOpened.subject) || '',
            agency: (lastOpened && lastOpened.agency) || '',
            date: (lastOpened && lastOpened.date) || '',
          };
          if (res.kind === 'zip') {
            if (!globalThis.GW_ZIP) throw new Error('ZIP 解壓縮模組未載入');
            const picked = globalThis.GW_ZIP.pickFiles(await globalThis.GW_ZIP.unzip(res.buf));
            if (!picked.length) throw new Error('壓縮檔內沒有可用檔案');
            if (picked.reduce((n, f) => n + f.data.length, 0) > 45 * 1024 * 1024) throw new Error('附件合計超過 45 MB');
            return {
              meta,
              files: picked.map((f) => ({ name: f.name, type: mimeOf(f.name), size: f.data.length, b64: toB64(f.data) })),
            };
          }
          const u8 = new Uint8Array(res.buf);
          const name = `${docNo || '公文'}_print.pdf`;
          return { meta, files: [{ name, type: 'application/pdf', size: u8.length, b64: toB64(u8) }] };
        };
        const runFileAction = async (action) => {
          setHdnStatus('讀取公文 PDF 與附件中…');
          try {
            const { meta, files } = await fetchEicFiles();
            if (action === 'email') {
              setHdnStatus('整理轉寄內容…');
              chrome.runtime.sendMessage({ type: 'GW_PREPARE_EMAIL', meta, files }, (r) => {
                if (chrome.runtime.lastError || !r || !r.ok) {
                  setHdnStatus(`⚠ ${(r && r.error) || '整理轉寄失敗'}`, true);
                  return;
                }
                setHdnStatus(`✓ 已備妥 ${r.files.length} 份檔案`);
                openEdmsEmailModal(r.draft, r.files, files);
              });
              return;
            }
            setHdnStatus(action === 'post' ? '開啟校網中…' : '存檔中…');
            chrome.runtime.sendMessage({ type: 'GW_HANDOFF', action, meta, files }, (r) => {
              if (chrome.runtime.lastError || !r || !r.ok) {
                setHdnStatus(`⚠ ${(r && r.error) || '處理失敗'}`, true);
                return;
              }
              if (action === 'save') bumpStat('save');
              setHdnStatus(action === 'post' ? `✓ 已送出 ${files.length} 個檔案至校網` : `✓ 已存 ${r.saved} 個檔案到下載／公文`);
            });
          } catch (err) {
            setHdnStatus(`⚠ ${String((err && err.message) || err)}`, true);
          }
        };

        // 第一層選單 2：📤 傳校網公告
        const postItem = d.createElement('button');
        postItem.type = 'button';
        postItem.style.cssText = menuItemCss;
        postItem.innerHTML = '<span>📤 傳校網公告</span>';
        postItem.addEventListener('mouseenter', closeSub);
        postItem.addEventListener('click', (e2) => {
          e2.preventDefault();
          e2.stopPropagation();
          closeMenu();
          runFileAction('post');
        });
        menu.appendChild(postItem);

        // 第一層選單 3：📥 存檔
        const saveItem = d.createElement('button');
        saveItem.type = 'button';
        saveItem.style.cssText = menuItemCss;
        saveItem.innerHTML = '<span>📥 存檔（本文＋附件）</span>';
        saveItem.addEventListener('mouseenter', closeSub);
        saveItem.addEventListener('click', (e2) => {
          e2.preventDefault();
          e2.stopPropagation();
          closeMenu();
          runFileAction('save');
        });
        menu.appendChild(saveItem);

        // 第一層選單 4：✉ 轉寄 Email（純本機＋複製無障礙 HTML／加日曆）
        const emailItem = d.createElement('button');
        emailItem.type = 'button';
        emailItem.style.cssText = menuItemCss;
        emailItem.innerHTML = '<span>✉ 轉寄 / 複製無障礙內容</span>';
        emailItem.addEventListener('mouseenter', closeSub);
        emailItem.addEventListener('click', (e2) => {
          e2.preventDefault();
          e2.stopPropagation();
          closeMenu();
          runFileAction('email');
        });
        menu.appendChild(emailItem);

        // 第一層選單 4：⚙ 我的設定
        const setupItem = d.createElement('button');
        setupItem.type = 'button';
        setupItem.style.cssText = menuItemCss + 'margin-bottom:0;font-weight:400;color:#475569;';
        setupItem.innerHTML = '<span>⚙ 我的設定（範本／校網）</span>';
        setupItem.addEventListener('mouseenter', closeSub);
        setupItem.addEventListener('click', (e2) => {
          e2.preventDefault();
          e2.stopPropagation();
          closeMenu();
          try { chrome.runtime.sendMessage({ type: 'GW_OPEN_OPTIONS' }); } catch (err) { /* ignore */ }
        });
        menu.appendChild(setupItem);

        d.body.appendChild(menu);
      });
      topWrap.append(btn, status);
      hdnBox.insertAdjacentElement('afterend', topWrap);
    }
  }
  function mountTainanInlineToolbar() {
    if (isNewDocTemplateContext(document)) {
      const floatWrap = $('.wrap');
      if (floatWrap) floatWrap.hidden = true;
      return;
    }
    mountTainanCreateHdnBtn();
    for (const d of collectFrameDocs(window)) {
      if (isNewDocTemplateContext(d) || tnDocDecided || isTainanCountersignDoc()) {
        const old = d.getElementById('gw-tn-toolbar');
        if (old) old.remove();
        continue;
      }
      const td = d.querySelector('td[name="本文"]');
      if (!td) continue;
      const paraIframe = td.querySelector('iframe[src*="paraedit"]');
      if (!paraIframe) continue;
      if (!d.getElementById('gw-tn-tb-style')) {
        const st = d.createElement('style');
        st.id = 'gw-tn-tb-style';
        st.textContent = `
          #gw-tn-toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 6px 10px; margin: 4px 0 6px;
            background: #eef7f0; border: 1px solid #86efac; border-radius: 6px; font: 12.5px/1.4 "Microsoft JhengHei", sans-serif; color: #14532d; box-sizing: border-box; width: 100%; }
          #gw-tn-toolbar .gw-tb-title { font-weight: 700; white-space: nowrap; }
          #gw-tn-toolbar-btns { display: inline-flex; flex-wrap: wrap; gap: 5px; align-items: center; }
          #gw-tn-toolbar .gw-tb-btn { border: 1px solid #2f6f3e; background: #fff; color: #14532d; border-radius: 4px; padding: 2px 9px;
            font: 600 12.5px/1.4 "Microsoft JhengHei", sans-serif; cursor: pointer; white-space: nowrap; }
          #gw-tn-toolbar .gw-tb-btn:hover { background: #dcfce7; }
          #gw-tn-toolbar .gw-tb-btn.rec { border-color: #eab308; background: #fefce8; color: #854d0e; }
          #gw-tn-toolbar .gw-tb-chk { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; font-weight: 600; color: #14532d; cursor: pointer; user-select: none; }
          #gw-tn-toolbar .gw-tb-setup { border: 1px solid #94a3b8; background: #f8fafc; color: #334155; border-radius: 4px; padding: 2px 8px;
            font: 12px/1.4 "Microsoft JhengHei", sans-serif; cursor: pointer; }
          #gw-tn-toolbar .gw-tb-setup:hover { background: #e2e8f0; }
          #gw-tn-toolbar .gw-tb-msg { font-size: 12px; font-weight: 600; margin-left: auto; }
        `;
        (d.head || d.documentElement).appendChild(st);
      }
      if (!d.getElementById('gw-tn-toolbar')) {
        const bar = d.createElement('div');
        bar.id = 'gw-tn-toolbar';
        const title = d.createElement('span');
        title.className = 'gw-tb-title';
        title.textContent = '✍ 擬辦小幫手：';
        const btns = d.createElement('span');
        btns.id = 'gw-tn-toolbar-btns';
        const chkWrap = d.createElement('label');
        chkWrap.className = 'gw-tb-chk';
        const chk = d.createElement('input');
        chk.type = 'checkbox';
        chk.id = 'gw-tn-clear-sm';
        chk.checked = tnClearShuoMing;
        chk.addEventListener('change', () => {
          tnClearShuoMing = chk.checked;
          try { chrome.storage.local.set({ tnClearShuoMing }); } catch (e) { /* ignore */ }
        });
        chkWrap.append(chk, d.createTextNode('清除說明段'));
        const setup = d.createElement('button');
        setup.type = 'button';
        setup.className = 'gw-tb-setup';
        setup.textContent = '⚙ 設定範本';
        setup.addEventListener('click', () => {
          try { chrome.runtime.sendMessage({ type: 'GW_OPEN_OPTIONS' }); } catch (e) { /* ignore */ }
        });
        const tbMsg = d.createElement('span');
        tbMsg.id = 'gw-tn-tb-msg';
        tbMsg.className = 'gw-tb-msg';
        bar.append(title, btns, chkWrap, setup, tbMsg);
        const targetWrap = paraIframe.closest('span') || paraIframe.parentElement;
        if (targetWrap && targetWrap.parentElement === td) td.insertBefore(bar, targetWrap);
        else td.insertBefore(bar, td.firstChild);
        renderTainanToolbar();
      }
      const floatWrap = $('.wrap');
      if (floatWrap) floatWrap.hidden = true;
    }
  }
  setInterval(mountTainanInlineToolbar, 800);

  let modeObs = null;
  function mount() {
    if (isNewDocTemplateContext(document)) return;
    if (!host.isConnected) document.body.appendChild(host);
    if (isTainanEic()) {
      const floatWrap = $('.wrap');
      if (floatWrap) floatWrap.hidden = true;
    }
    syncMode();
    mountTainanInlineToolbar();
    if (!modeObs && document.body) {
      let obsTimer = 0;
      modeObs = new MutationObserver(() => {
        if (obsTimer) return;
        obsTimer = setTimeout(() => { obsTimer = 0; syncMode(); }, 120);
      });
      modeObs.observe(document.body, { childList: true, subtree: true });
    }
    tryPending();
  }
  if (document.body) mount(); else document.addEventListener('DOMContentLoaded', mount);
})();
