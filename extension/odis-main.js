/*
 * 台南 SPEED30 清單頁（odm.tn.edu.tw）頁面世界（MAIN world）輔助程式：
 * 操作 Kendo UI DropDownList 與 Kendo MVVM（ISOLATED world 摸不到 jQuery / kendoDropDownList）。
 * 由 odis.js 透過 window.postMessage 呼叫。
 */
(function () {
  'use strict';
  if (window.__gwOdisMain) return;
  window.__gwOdisMain = true;

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  async function waitFor(fn, timeout = 10000, step = 150) {
    const end = Date.now() + timeout;
    for (;;) {
      let v = null;
      try { v = fn(); } catch (e) { v = null; }
      if (v) return v;
      if (Date.now() > end) return null;
      await sleep(step);
    }
  }

  // ---------- 臺南 SPEED30 取檔（依系統「下載所有來文檔案」程序：查權限 → 建工作 → 取 ZIP → 寫入異動紀錄） ----------
  const isSecret = (it) => String(it && it.ConfidentialityClass == null ? '' : it.ConfidentialityClass) !== '1';
  function findGridRecordByDocNo(docNo) {
    const $ = window.jQuery || window.$;
    if (!$ || !window.kendo) return null;
    const funcId = $('.fn-head .is-active').attr('data-speed-funcid') || '';
    for (const el of document.querySelectorAll('[data-role="grid"]')) {
      const grid = $(el).data('kendoGrid');
      if (!grid || !grid.tbody || !grid.tbody[0]) continue;
      for (const tr of grid.tbody[0].querySelectorAll('tr.k-master-row')) {
        const it = grid.dataItem(tr);
        if (it && String(it.DocNumber || '') === String(docNo)) return { item: it, funcId };
      }
    }
    return null;
  }
  async function fetchTainanZip(docNo) {
    const $ = window.jQuery || window.$;
    const rec = findGridRecordByDocNo(docNo);
    if (!rec) throw new Error('找不到這份公文，請重新整理頁面');
    if (isSecret(rec.item)) throw new Error('密件或密等不明的公文不提供下載與轉發');
    const val = (id) => $(`[data-speed-id=${id}]`).val();
    const listUrl = $('#tab3').attr('data-speed-url');
    const dlUrl = $('#DownloadAllFiles').attr('data-speed-url');
    const logUrl = val('InsChgInfoUrl');
    if (!listUrl || !dlUrl || !logUrl || !window.DownloadAllHandler) {
      throw new Error('找不到系統的下載功能，請先改用系統的「相關電子檔案 → 下載所有來文檔案」');
    }
    const call = (jq, what) => new Promise((ok, no) => jq.then(ok, (e) => {
      const j = e && e.responseJSON;
      const m = j && (j.Message || (j[0] && j[0].Message));
      no(new Error(`${what}失敗${m ? '：' + m : (e && e.status ? `（${e.status}，可能已登出）` : '')}`));
    }));
    const item = rec.item.toJSON();
    item.FunctionId = rec.funcId;
    item.isSignSearch = val('isSignSearch') === 'Y';
    const tab = await call($.post(listUrl, item), '讀取檔案清單');
    if (!tab || tab.ShowInfo !== true) throw new Error('沒有權限讀取這份公文的電子檔案');
    const files = (tab.Tab3Info || []).filter((f) => !f.PreviewTool && /^E[01]$/.test(f.Kind || '') && f.isShowLink !== false);
    if (!files.length) throw new Error('這份公文沒有可下載的來文檔案（可能是紙本或自己創的簽稿）');
    const param = { compId: item.CompId, docNumber: item.DocNumber, kind: '', guid: window.kendo.guid() };
    await call(window.DownloadAllHandler.DownloadAllInDetailView(param), '準備下載');
    const r = await fetch(`${dlUrl}?${$.param(param)}`, { credentials: 'include' });
    if (!r.ok) throw new Error(`下載失敗（${r.status}）`);
    const buf = await r.arrayBuffer();
    try {
      const L = window.i18n && window.i18n.Label;
      if (L) await $.post(logUrl, { CompId: item.CompId, DocNumber: item.DocNumber, ChangeContent: `${L.AttacheInfo}：${L.DownloadAllSourceFiles}` });
    } catch (e) { /* 異動紀錄失敗不阻斷 */ }
    return buf;
  }
  window.addEventListener('message', async (ev) => {
    if (ev.origin !== location.origin || !ev.data || ev.data.type !== 'GWTN_FETCH') return;
    const replyWin = ev.source || window;
    const { id, docNo } = ev.data;
    try {
      const buf = await fetchTainanZip(docNo);
      replyWin.postMessage({ type: 'GWTN_RESULT', id, ok: true, buf }, location.origin, [buf]);
    } catch (err) {
      replyWin.postMessage({ type: 'GWTN_RESULT', id, ok: false, error: String((err && err.message) || err) }, location.origin);
    }
  });
  window.addEventListener('message', async (ev) => {
    if (ev.source !== window || ev.origin !== location.origin || !ev.data || ev.data.type !== 'GWTN_FETCH_NOTES') return;
    const { id, docNos = [] } = ev.data;
    const $ = window.jQuery || window.$;
    if (!$) return window.postMessage({ type: 'GWTN_NOTES_RESULT', id, ok: false, notes: {} }, location.origin);
    const infoUrl = $('#tab1').attr('data-speed-url') || '/SPEED30/api/AjaxData/GetDocInformation?supportAuthorization=False';
    const tok = $('input[name="__RequestVerificationToken"]').val() || '';
    const fmtDt = (v) => {
      if (!v) return '';
      const d = new Date(v);
      if (isNaN(d)) return '';
      return `${d.getFullYear() - 1911}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    };
    const notes = {};
    const queue = [...docNos];
    const workers = Array.from({ length: Math.min(5, queue.length) }, async () => {
      while (queue.length) {
        const docNo = queue.shift();
        const rec = findGridRecordByDocNo(docNo);
        if (!rec) continue;
        try {
          const it = rec.item.toJSON();
          it.FunctionId = rec.funcId;
          if (tok) it.__RequestVerificationToken = tok;
          const r = await $.post(infoUrl, it);
          const t1 = r && r.Tab1Info;
          if (t1) {
            notes[docNo] = {
              note: String(t1.DecisionDescription || '').replace(/\s+/g, ' ').trim(),
              commitDate: fmtDt(t1.DecisionDate),
            };
          }
        } catch (e) { /* 單筆失敗不影響其他筆 */ }
      }
    });
    await Promise.all(workers);
    window.postMessage({ type: 'GWTN_NOTES_RESULT', id, ok: true, notes }, location.origin);
  });

  let busy = false;
  window.addEventListener('message', async (ev) => {
    if (ev.source !== window || !ev.data || ev.data.type !== 'GW_TN_ARCHIVE_FILL' || busy) return;
    busy = true;
    const expectedDocNo = String(ev.data.docNo || '').trim();
    const reply = (ok, msg) => window.postMessage({ type: 'GW_TN_ARCHIVE_DONE', docNo: expectedDocNo, ok, msg }, '*');
    try {
      // 1. 等待「決行歸檔註記」彈窗表單載入完成
      const form = await waitFor(() => {
        const f = document.querySelector('form#NoteDecisionAndSendArchiveInfo');
        if (!f) return null;
        const dt = f.querySelector('#DecisionType');
        const saveBtn = f.closest('.form-box, .k-window')?.querySelector('a[data-speed-control="Save"]');
        if (!dt || !saveBtn) return null;
        if (expectedDocNo) {
          const dn = (f.querySelector('#DocNumber') || {}).value || '';
          if (dn && dn.trim() !== expectedDocNo) return null;
        }
        return f;
      }, 10000, 150);
      if (!form) return reply(false, '等不到「決行歸檔註記」表單開啟');

      const $ = window.jQuery || window.$;
      const dtEl = form.querySelector('#DecisionType');
      const ddl = $ && dtEl && $(dtEl).data('kendoDropDownList');
      if (!ddl) return reply(false, '找不到「決行類別」Kendo 下拉選單');

      // 2. 選擇「單位檔案室(存查)」(value = "6")
      ddl.value('6');
      ddl.trigger('change');
      if ($ && dtEl) $(dtEl).trigger('change');

      // 3. 等待系統自動帶入分類號、案次號與保存年限
      const reqCls = (document.querySelector('input[data-speed-id="RequiredClassificationNumber"]') || {}).value === 'True';
      const reqFolder = (document.querySelector('input[data-speed-id="RequiredFolderNumber"]') || {}).value === 'True';
      const ready = await waitFor(() => {
        const clsOk = !reqCls || !!((form.querySelector('#ClassificationNumberIdentity') || {}).value || (form.querySelector('#ClassificationNumberIdentityList') || {}).value);
        const folderOk = !reqFolder || !!((form.querySelector('#FolderNumber') || {}).value);
        const retOk = !!((form.querySelector('#RetentionPeriod') || {}).value);
        return clsOk && folderOk && retOk;
      }, 6000, 150);

      if (!ready) {
        return reply(false, '已選「單位檔案室(存查)」，但分類號／案次號／保存年限尚未自動帶入，請確認後手動按「送出」');
      }

      // 4. 點擊「送出」
      await sleep(200);
      const saveBtn = form.closest('.form-box, .k-window')?.querySelector('a[data-speed-control="Save"]');
      if (!saveBtn) return reply(false, '找不到「送出」按鈕');
      saveBtn.click();
      reply(true, '已選「單位檔案室(存查)」並自動送出');
    } catch (err) {
      reply(false, String(err && err.message || err));
    } finally {
      busy = false;
    }
  });
})();
