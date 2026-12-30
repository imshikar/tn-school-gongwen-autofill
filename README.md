# 公文自動填入小幫手（臺南市學校版）

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-green.svg" alt="MIT License"></a>
  <img src="https://img.shields.io/badge/Chrome-Manifest%20V3-4285F4.svg" alt="Chrome Manifest V3">
  <img src="https://img.shields.io/badge/Target-%E8%87%BA%E5%8D%97%E5%B8%82%20SPEED30%20%2F%20XOOPS-0f766e.svg" alt="臺南市 SPEED30 / XOOPS">
  <img src="https://img.shields.io/badge/Privacy-100%25%20%E6%9C%AC%E6%A9%9F%E9%81%8B%E8%A1%8C%EF%BC%8F%E9%9B%B6%E5%A4%96%E9%83%A8%20AI-15803d.svg" alt="100% 本機運行">
</p>

> 本專案 Fork 自 **[cagoooo/tw-school-gongwen-autofill](https://github.com/cagoooo/tw-school-gongwen-autofill)**（原作者：阿凱老師｜桃園市龍潭區石門國民小學），針對**臺南市第 3 代公文系統（`odm.tn.edu.tw` / SPEED30 / DocNet）**與**臺南市各校 XOOPS 校網（`*.tn.edu.tw`）**進行在地化適配與介面整合。

---

## 🖼️ 介面示意

<p align="center">
  <img src="docs/store/tn-eic-menu.png" alt="臺南 SPEED30 公文小幫手兩級選單" width="760">
</p>

---

## ✨ 目前功能

### 1. 公文清單頁
- **決行／決存單筆一鍵歸檔（`🗄 歸檔`）**：於 `公文文號` 前自動插入「小幫手」欄位，偵測 `決` / `決存` 列，點擊後自動選取該列、開啟「決行歸檔註記」、切換 `單位檔案室(存查)` 並送出。
- **決行／決存批次歸檔（`🗄 批次歸檔`）**：開窗預設全不勾選，支援關鍵字篩選與逐筆依序自動歸檔（含進度條與隨時暫停／停止）。

### 2. 公文編輯區
- **標題列「⚡ 公文小幫手 ▾」兩級選單**：
  - **✍ 一鍵簽辦 ▸**：選取範本後若尚未進入簽辦模式，自動點擊 `簡易簽辦` → 自動開啟「檔號及保存年限」填入預設分類號／案次號 → 寫入「擬辦：」並自動補上結尾句號（支援勾選 **`清除說明段`**，清空後從第一行加入 `擬辦：`）。
  - **📤 傳校網公告**：在瀏覽器記憶體抓取公文本文 PDF 與所有附件（不落地存下載夾），自動開啟貴校 XOOPS 新增公告頁並填入 WCAG 2.2 無障礙 HTML 與附檔。
  - **📥 存檔（本文＋附件）**：將本文與附件依中文語意命名存至「下載／公文／年月／文號_主旨／」。
  - **✉ 轉寄 / 複製無障礙內容**：純本機整理 Email 草稿、附檔、`〈/〉複製無障礙 HTML` 與 `📅 加入 Google 日曆`。
- **表單內「✍ 擬辦小幫手」工具列**：於擬辦編輯框上方提供一鍵範本按鈕與 `清除說明段` 勾選（與上方選單雙向同步）。
- **底端狀態操作列**：填完分類號與擬辦後於視窗最下方顯示 **`🚀 傳送下一關`** 與完成提示。
- **創稿排除**：開啟「開新文件對話盒【公文橫書範本】」（`CreateDraft: true`）時自動隱藏不干擾。

### 3. 公文附件網頁內直接預覽（免下載直接看）
- **點擊即看、免開外部軟體**：於公文清單「相關電子檔案」或公文編輯區右側「來文資料」樹狀圖直接點擊附件，即可於網頁內開啟 **`⚡ 公文小幫手` 預覽視窗（Dialog）**，不需先下載到電腦再用外部軟體開啟。
- **支援多種常見格式（100% 本機解析）**：
  - **PDF**：內建 `pdf.js` 逐頁高清渲染，支援放大／縮小／`1:1` 重設。
  - **ODF 系列（`.odt` / `.ods` / `.odp` / `.odf`）**：純本機解壓渲染 ODT 文件（含段落樣式、表格、內嵌圖片）、ODS 試算表（支援多工作表分頁切換）、ODP 簡報逐頁瀏覽與 ODF 公式。
  - **圖片（`PNG` / `JPG` / `GIF` / `WebP` / `BMP` / `SVG`）**：視窗內直接檢視並支援縮放。
- **中文附件名稱對應**：自動對照來文「`附件：`」欄，將系統流水號檔名轉為中文附件名稱顯示於預覽標題；右上角亦保留「**⬇ 下載原檔**」按鈕，遇不支援預覽的格式會自動改為正常下載。

<p align="center">
  <img src="docs/store/tn-file-viewer.jpeg" alt="公文附件網頁內直接預覽視窗" width="760">
</p>

---

## 🚀 本機載入安裝

### 方式一：下載 Release 壓縮檔（推薦，免用 Git）
1. 前往本專案 **[GitHub Releases 頁面](https://github.com/imshikar/tn-school-gongwen-autofill/releases/latest)**，下載最新的 `tn-school-gongwen-autofill-v*.zip` 並解壓縮到電腦中（例如桌面或文件資料夾，**之後請勿刪除該資料夾**）。
2. 打開 Chrome 網址列輸入 `chrome://extensions`
3. 開啟右上角「**開發人員模式**」
4. 點擊左上角「**載入未封裝項目**」，選擇剛才解壓縮出來的資料夾（內含 `manifest.json` 的那一層）
5. 首次使用請點開擴充功能「⚙ 我的設定」，填寫預設**分類號／案次號**、**常用擬辦範本**與**貴校校網首頁網址**（如 `https://www.XXX.tn.edu.tw`）

### 方式二：使用 Git Clone（開發者）
```bash
git clone https://github.com/imshikar/tn-school-gongwen-autofill.git
```
再依上述步驟 2～5 操作，載入時選擇專案中的 `extension/` 資料夾即可。

---

## 📚 技術文件與隱私承諾

- **臺南公文系統改造 Know-How**：[docs/TAINAN-SPEED30-GUIDE.md](docs/TAINAN-SPEED30-GUIDE.md)
- **隱私與資安**：100% 本機瀏覽器運行、絕不回傳任何第三方伺服器、絕不接外部 AI API、絕不讀取或儲存憑證 PIN 碼。
- **授權條款**：依原專案採用 [MIT License](LICENSE) 開源授權。
