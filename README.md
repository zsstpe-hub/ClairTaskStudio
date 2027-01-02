# 任務工作台

用 Google 試算表當資料庫的任務工作台，前端呼叫後端後即時讀寫任務。

- **前端**：HTML + CSS + JavaScript（無框架），放在 GitHub Pages
- **後端**：Google Apps Script 網頁應用程式（[`backend/Code.gs`](backend/Code.gs)）
- **資料**：Google 試算表，一列一個任務

程式怎麼運作、每個檔案做什麼，請看 [程式碼導讀](程式碼導讀.md)。

## 功能
- 本週節奏：週一到週日時間帶，把任務拖到某一天就會改期限（手機長按再拖）
- 依專案分組的任務清單，點狀態鈕就前往下一步（未開始 → 進行中 → 待審核 → 已完成）
- 子任務勾選與進度、卡住原因、E／S／G 永續面向
- 專案花園：完成越多，植物葉子越多；全部完成會開花
- 工作量、永續面向比例、一鍵產生週報
- API 紀錄：顯示每次前端呼叫後端送了什麼、回了什麼
- 深淺色、手機版；已接上 Google 試算表，右上角設定可切回示範模式（資料存在瀏覽器）

## API
| 方法 | 參數 | 說明 |
|---|---|---|
| GET | `?action=ping` | 測試連線 |
| GET | `?action=list` | 讀取全部任務 |
| POST | `{action:'create', task}` | 新增 |
| POST | `{action:'update', id, changes}` | 修改（含狀態、期限） |
| POST | `{action:'delete', id}` | 刪除 |
| POST | `{action:'seed'}` | 試算表沒有任務時放入範例 |

POST 用 `Content-Type: text/plain` 送 JSON，避免瀏覽器的 CORS 預檢。

## 版本
每一版保存在 `versions/` 資料夾。
