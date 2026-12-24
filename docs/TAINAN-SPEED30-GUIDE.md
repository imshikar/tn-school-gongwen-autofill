# 臺南市公文系統（SPEED30 / DocNet）開發與改造 Know-How 筆記

本文件整理自本專案對接臺南市公文系統（`https://odm.tn.edu.tw/`）過程中實測驗證的 DOM 結構、前端框架特性、API 行為與避坑要點，供後續獨立開新專案時直接作為技術藍圖參考。

---

## 一、系統技術棧與執行環境總覽

臺南市公文系統主要分為兩大截然不同的前端技術區塊，兩者都在同一個網域 `https://odm.tn.edu.tw/` 下，且大量依賴 **頁面世界（`MAIN` world）** 的 JS 物件，因此 Chrome Extension（Manifest V3）必須採用 **`ISOLATED` + `MAIN` 雙世界架構**（透過 `window.postMessage` 溝通）：

| 區塊 | 網址特徵 | 前端技術 | 關鍵全域物件 / 控制方式 |
|---|---|---|---|
| **公文清單頁** | `https://odm.tn.edu.tw/*`（排除 `/EIC*`） | **Kendo UI Grid + Kendo MVVM** | `jQuery`、`$(el).data('kendoDropDownList')`、`data-bind`、`data-speed-id` |
| **公文編輯器** | `https://odm.tn.edu.tw/SPEED30/SUPERDESK/SUPERDESK/EIC*` | **EIC Shell + DocNet XML 表單 + `paraeditx.htm` (`kix` 編輯器)** | `apiDOCN`、`TreeEditor`、`g_edit`（位於最內層 `jdoc.htm`） |
| **校網端** | `https://*.tn.edu.tw/*modules/school/*` | **XOOPS 校網模組** | `CKEDITOR.instances.editor_content`、`flatpickr` |

### Manifest V3 建議注入設定
- `host_permissions`：`["https://odm.tn.edu.tw/*", "https://*.tn.edu.tw/*"]`
- **清單頁腳本**：`matches: ["https://odm.tn.edu.tw/*"]`、`exclude_matches: ["https://odm.tn.edu.tw/SPEED30/SUPERDESK/SUPERDESK/EIC*"]`、`all_frames: true`（同時注入 `ISOLATED` 與 `world: "MAIN"`）。
- **編輯器腳本**：`matches: ["https://odm.tn.edu.tw/SPEED30/SUPERDESK/SUPERDESK/EIC*"]`（同時注入 `ISOLATED` 與 `world: "MAIN"`；因編輯器內層為同源 `<iframe>`，從外層 `/EIC` 可直接遞迴存取子框架）。

---

## 二、公文清單頁（Kendo UI Grid）實戰 Know-How

### 1. Kendo UI Grid「雙表分離」陷阱
Kendo UI Grid 開啟捲動時，**表頭與內容是兩張分開的 `<table>`**：
- 表頭在 `.k-grid-header table` 裡的 `<thead>`
- 資料在 `.k-grid-content table` 裡的 `<tbody role="rowgroup">`
- **避坑**：不能用 `tr.closest('table')` 找 `<thead>`，必須透過 `tr.closest('.k-grid').querySelector('.k-grid-header thead tr')` 跨表對應欄位。

### 2. 關鍵欄位 `data-field` 對照表
表頭 `<th>` 帶有穩定的 `data-field` 與 `data-title` 屬性：
- `DocNumber`（公文文號）：格內為 `<a data-speed-id="docNumber" data-speed-action="HandleDocument">1150037095 (線)</a>`
  - 用 `/\b(\d{10})\b/` 抽出 10 碼文號；`(線)` 代表線上簽核。
  - 點擊該 `<a>` 即開啟 `/EIC` 編輯器。
- `SubjectDisplay`（主旨）：格內為 `<a class="page-slide-click" href="#">...</a>`（點擊滑出右側明細面板）。
- `SourceDepartment`（來文單位）
- `Deadline`（限辦日期）：格式為民國年 `YYY/MM/DD`（例如 `115/12/29`）。
- `DecisionDate`（決）：**已決行可歸檔的列會顯示 `決` 或 `決存`**。
- `CloseoutDate`（結）

### 3. 在「公文文號」前插入獨立自訂欄位
若不想把按鈕塞在文號格內，可在 `.k-grid` 同步插入新欄位以維持寬度與欄位索引對齊：
1. `.k-grid-header colgroup`：在 `DocNumber` 對應 index 前插入 `<col style="width:125px" data-gw-col="1">`
2. `.k-grid-header thead tr`：在 `th[data-field="DocNumber"]` 前插入 `<th data-gw-col="1" class="k-header">小幫手</th>`
3. `.k-grid-content colgroup`：在相同 index 前插入 `<col style="width:125px" data-gw-col="1">`
4. 每列 `<tr class="k-master-row">`：在文號 `<td>` 前插入 `<td class="gw-action-cell" data-gw-col="1">`
> **注意**：`<th>` 與 `<td>` 同步插在 `DocNumber` 前方後，`headRow.cells` 與 `tr.cells` 的索引仍然完全一致，不會破壞 `data-field` 欄位的取值。

### 4. 單筆與批次「決行歸檔」流程
台南 SPEED30 的歸檔**直接在清單頁完成**，不需要進 `/EIC`：
1. **篩選條件**：`DecisionDate` 欄位文字去除空白後符合 `/^(決|決存)$/`。
2. **觸發工具列按鈕**：清單上方的 `a[data-speed-id="DecisionArchiveNotes"]`（決行歸檔註記）綁定 `data-bind="enabled: SelectSingleRow"`。
   - **步驟**：先取消勾選其他列的 `tbody tr input[type="checkbox"]`，再勾選目標列的 `input[type="checkbox"]`，等待該按鈕移除 `k-state-disabled` / `disabled` 後點擊。
3. **操作「決行歸檔註記」Kendo 彈窗（`form#NoteDecisionAndSendArchiveInfo`）**：
   - 必須在 **`MAIN` world** 使用 jQuery 取得 Kendo DropDownList 實例：
     ```js
     const $dt = window.jQuery('#DecisionType');
     const ddl = $dt.data('kendoDropDownList');
     ddl.value('6'); // "6" = 單位檔案室(存查)；"3" = 單發；"5" = 取消決行
     ddl.trigger('change');
     $dt.trigger('change');
     ```
   - 選完 `6`（`單位檔案室(存查)`）後，系統會自動帶入：
     - 分類號（`#ClassificationNumberIdentity` / `#ClassificationNumberIdentityList`）
     - 案次號（`#FolderNumber`）
     - 保存年限（`#RetentionPeriod`）
   - 若 `input[data-speed-id="RequiredClassificationNumber"]` / `RequiredFolderNumber` 為 `"True"`，應等待上述欄位皆有值後再點擊送出按鈕 `a[data-speed-control="Save"]`。
   - **送出行為**：送出後直接顯示進度條完成歸檔，**不需額外確認或憑證 PIN 碼視窗**。
4. **批次歸檔**：對勾選清單依序執行上述流程，每筆送出後等待 `form#NoteDecisionAndSendArchiveInfo` 從 DOM 消失（並間隔約 800ms 讓 Grid 刷新）再送下一筆。

---

## 三、公文編輯器（`/EIC` → DocNet → `paraeditx.htm` → `jdoc.htm`）Know-How

### 1. 四層巢狀架構（最容易踩坑的地方）
打開 `/SPEED30/SUPERDESK/SUPERDESK/EIC` 後，實際結構為四層同源巢狀視窗：
1. **外層 `/EIC`（`module02`）**：
   - 擁有 `apiDOCN`、`EditorMethod`、`CanvasEditor`、`NoteEditor`、`InsertOpinion(strValue, event)`。
   - 注意：`InsertOpinion` 操作的是外層簽核意見框 `$('.comment-content .active textarea')[0]`，**不是公文本文的「擬辦：」**。
2. **DocNet 表單 `<iframe>`（含 `<tbody id="elmLayout">`）**：
   - `td[name="檔號及保存年限"]`（如 `115/329`）
   - `td[name="管理整合資訊"]`（包含文號、承辦處室、職稱、電話）
   - `td[name="附件檔案"]`
   - `td[name="本文"].DocPara`：裡面包著 `<iframe src="../instance/paraeditx.htm?...">`
3. **`paraeditx.htm` `<iframe>`**：
   - 擁有 **`TreeEditor`**、**`Focus()`**、**`DoSavePara`**、**`DoSaveDoc`**。
   - **坑 1**：頁面上可能有多個 `paraeditx.htm` iframe，其中可能有完全空白（`div[type="div_paragraph"]` 為 0 個）的框架，必須遞迴掃描並挑選真正含有 `擬辦` 段落（或非空白）的那一個。
   - **坑 2**：`paraeditx.htm` 本身裡面還包了一層子 iframe！
4. **`jdoc.htm` `<iframe>`（`/file_system/docnet/jdocs2/jdoc.htm`，位於 `paraeditx.htm` 內）**：
   - 真正的逐字編輯器 DOM 在這裡：
     - 段落：`div[type="div_paragraph"].kix-paragraphrenderer`
     - 單字：`span[type="span_editable"].key-char`
     - 行尾結點：`span[type="span_line_end"]`
   - **真正的編輯器核心物件 `g_edit` 住在 `jdoc.htm` 的 `window.g_edit`**！

### 2. 正確將文字寫入「擬辦：」段落的方法
- **無效做法**：
  - 直接改 `.innerHTML` / `.textContent`（會破壞內部 XML 模型，存檔時會遺失）。
  - `document.execCommand('insertText', false, ...)`（回傳 `false`）。
  - 僅呼叫 `TreeEditor.setCaretTo(lastEnd)`（只會搬動畫面上的游標 DOM `#div_pos`，**不會更新 `g_edit` 內部的游標狀態**，導致 `insertString` 仍寫在原本的 `說明：` 後面）。
- **實測有效做法**（比照 `TreeEditor.setCaretPositionToTopicHead` 的原生邏輯）：
  1. 在 `jdoc.htm` 找到 `div[type="div_paragraph"]` 中文字以 `擬辦` 開頭的段落 `niBan`。
  2. 取出該段最後一個 `span[type="span_line_end"]` 作為 `lastEnd`。
  3. 從 `niBan.ownerDocument.defaultView` 取得 `gEdit = jdocWin.g_edit`。
  4. 計算字級 `fs`（預設 fallback `21.1281`），先綁定並觸發點擊同步內部游標，再呼叫 `insertString`：
     ```js
     const hid = te.getHitFontId(lastEnd);
     const st = hid ? gEdit.fonts().getFontStyle(hid) : null;
     const fs = (st ? gEdit.gui().pt2px(st.size) : 0) || 21.1281;
     gEdit.ime().bind(lastEnd, fs);
     gEdit.ime().click();
     te.insertString(text);
     ```

### 3. 編輯區 UI 融入建議
- 在 DocNet 表單的 `td[name="本文"]` 裡、`iframe[src*="paraedit"]` 的父容器正上方插入工具列（例如 `#gw-tn-toolbar`），即可直接將常用「擬辦範本」按鈕整合進表單畫面，避免左下角飄浮按鈕遮擋公文內容。

---

## 四、新專案後續可擴充的待研究項目

若新專案要補齊其餘功能，建議依序對接以下接點：
1. **公文 PDF 與附件下載（供「送校網 / 存檔 / 轉寄 Email」使用）**：
   - 觀察清單頁點擊主旨 `a.page-slide-click` 打開右側明細面板時，DevTools Network 分頁呼叫的明細 API 與本文 PDF / 附件下載端點（確認 GET/POST 參數與 Session Cookie）。
   - 下載二進位檔後，可直接沿用本專案全台通用的 `extension/parser.js` 進行公文解析與 WCAG 2.2 無障礙 HTML 轉換。
2. **編輯器進階自動化（存檔 / 傳送 / 簽核意見）**：
   - 確認 `paraeditx.htm` 的 `DoSavePara` / `DoSaveDoc` 與外層 `/EIC` `apiDOCN.SaveProject` / 傳送下一關按鈕的觸發順序。
   - 若部分情境需寫入「簽核意見框」而非本文「擬辦」，可直接操作外層的 `$('.comment-content .active textarea')`（即 `InsertOpinion` 目標）。
