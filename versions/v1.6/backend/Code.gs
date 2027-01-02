/**
 * 任務工作台 後端 API（Google Apps Script + Google 試算表）
 * ------------------------------------------------------------
 * 用法：在試算表裡按「擴充功能 → Apps Script」，把這整份貼上取代預設內容，
 *      再「部署 → 新增部署作業 → 網頁應用程式」，誰可以存取選「所有人」。
 *
 * API（前端用 fetch 呼叫）：
 *   GET  ?action=ping                         測試連線
 *   GET  ?action=list                         讀取全部任務
 *   POST {action:'create', task:{...}}        新增任務
 *   POST {action:'update', id, changes:{...}} 修改任務（含拖拉換欄、排序）
 *   POST {action:'delete', id}                刪除任務
 *   POST {action:'seed'}                      試算表沒有任務時，放入範例任務
 * POST 的 body 是 JSON 字串，前端用 Content-Type: text/plain 送出，避免瀏覽器的 CORS 預檢。
 */

const SHEET_NAME = 'Tasks';
const HEADERS = ['id', 'title', 'description', 'project', 'assignee', 'priority', 'due',
                 'status', 'checklist', 'esg', 'blockedReason', 'order',
                 'createdAt', 'updatedAt', 'completedAt'];
const STATUSES = ['未開始', '進行中', '待審核', '已完成'];
const PRIORITIES = ['緊急', '高', '中', '低'];
const ESG = ['', 'E', 'S', 'G'];
const EDITABLE = ['title', 'description', 'project', 'assignee', 'priority', 'due',
                  'status', 'checklist', 'esg', 'blockedReason', 'order'];
const MAX_LEN = { title: 80, description: 500, project: 30, assignee: 30, blockedReason: 120 };

/* ---------- 入口 ---------- */
function doGet(e) {
  const p = (e && e.parameter) || {};
  return handle_(p.action || 'list', p);
}

function doPost(e) {
  let body = {};
  try {
    body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ ok: false, error: '送來的資料不是正確的 JSON' });
  }
  return handle_(body.action, body);
}

function handle_(action, p) {
  try {
    switch (action) {
      case 'ping':
        return json_({ ok: true, sheet: getSheet_().getParent().getName(),
                       count: readAll_().length, serverTime: new Date().toISOString() });
      case 'list':
        return json_({ ok: true, tasks: readAll_(), serverTime: new Date().toISOString() });
      case 'create':
        return withLock_(function () { return json_({ ok: true, task: createTask_(p.task || {}) }); });
      case 'update':
        return withLock_(function () { return json_({ ok: true, task: updateTask_(p.id, p.changes || {}) }); });
      case 'delete':
        return withLock_(function () { deleteTask_(p.id); return json_({ ok: true, id: p.id }); });
      case 'seed':
        return withLock_(function () { return json_({ ok: true, added: seed_() }); });
      default:
        return json_({ ok: false, error: '不認得的 action：' + action });
    }
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err) });
  }
}

/* ---------- 試算表 ---------- */
function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) sh = ss.insertSheet(SHEET_NAME);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS])
      .setFontWeight('bold').setBackground('#E3E8DC');
    sh.setFrozenRows(1);
    // 全部欄位設成純文字，日期不會被自動轉成日期格式、也不會執行公式
    sh.getRange(1, 1, sh.getMaxRows(), HEADERS.length).setNumberFormat('@');
  }
  return sh;
}

function headerIndex_(sh) {
  const row = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  const idx = {};
  row.forEach(function (h, i) { if (String(h).trim()) idx[String(h).trim()] = i; });
  // 舊版試算表少了欄位時，自動補在最右邊
  let next = row.length;
  HEADERS.forEach(function (h) {
    if (!(h in idx)) {
      sh.getRange(1, next + 1).setValue(h).setFontWeight('bold').setBackground('#E3E8DC');
      sh.getRange(1, next + 1, sh.getMaxRows(), 1).setNumberFormat('@');
      idx[h] = next++;
    }
  });
  return idx;
}

function readAll_() {
  const sh = getSheet_();
  if (sh.getLastRow() < 2) return [];
  const idx = headerIndex_(sh);
  const values = sh.getRange(2, 1, sh.getLastRow() - 1, sh.getLastColumn()).getValues();
  const tasks = [];
  values.forEach(function (r) {
    if (!r[idx.id]) return;
    const t = {};
    HEADERS.forEach(function (h) { t[h] = cell_(r[idx[h]], h); });
    t.order = Number(t.order) || 0;
    t.checklist = parseList_(t.checklist);
    tasks.push(t);
  });
  return tasks;
}

function cell_(v, h) {
  if (v instanceof Date) {
    const tz = tz_();
    return h === 'due' ? Utilities.formatDate(v, tz, 'yyyy-MM-dd') : v.toISOString();
  }
  return v === null || v === undefined ? '' : String(v);
}

// 用試算表自己的時區換算日期，避免和 Apps Script 專案時區不同時差一天
function tz_() {
  return SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone() || Session.getScriptTimeZone();
}

function findRow_(sh, id) {
  if (!id) throw new Error('缺少任務 id');
  if (sh.getLastRow() < 2) throw new Error('找不到任務：' + id);
  const idx = headerIndex_(sh);
  const ids = sh.getRange(2, idx.id + 1, sh.getLastRow() - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) {
    if (String(ids[i][0]) === String(id)) return i + 2;
  }
  throw new Error('找不到任務：' + id + '（可能已被刪除）');
}

/* ---------- 新增 / 修改 / 刪除 ---------- */
function createTask_(input) {
  const sh = getSheet_();
  const idx = headerIndex_(sh);
  const t = clean_(input, true);
  const now = new Date().toISOString();
  t.id = 't_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  t.createdAt = now;
  t.updatedAt = now;
  t.completedAt = t.status === '已完成' ? (input.completedAt || now) : '';
  if (input.order === undefined || input.order === '' || isNaN(Number(input.order))) {
    const same = readAll_().filter(function (x) { return x.status === t.status; });
    t.order = same.reduce(function (m, x) { return Math.max(m, x.order); }, 0) + 1000;
  }
  const row = new Array(sh.getLastColumn()).fill('');
  HEADERS.forEach(function (h) { row[idx[h]] = toCell_(t[h]); });
  sh.appendRow(row);
  return t;
}

function updateTask_(id, changes) {
  const sh = getSheet_();
  const idx = headerIndex_(sh);
  const r = findRow_(sh, id);
  const range = sh.getRange(r, 1, 1, sh.getLastColumn());
  const row = range.getValues()[0];
  const current = {};
  HEADERS.forEach(function (h) { current[h] = cell_(row[idx[h]], h); });
  current.checklist = parseList_(current.checklist);
  const merged = {};
  EDITABLE.forEach(function (k) { merged[k] = (k in changes) ? changes[k] : current[k]; });
  const t = clean_(merged, false);
  t.id = current.id;
  t.createdAt = current.createdAt;
  t.updatedAt = new Date().toISOString();
  // 狀態變成「已完成」時記下完成時間，週報用；改回其他狀態就清掉
  if (t.status === '已完成') t.completedAt = current.completedAt || t.updatedAt;
  else t.completedAt = '';
  HEADERS.forEach(function (h) { row[idx[h]] = toCell_(t[h]); });
  range.setValues([row]);
  return t;
}

function deleteTask_(id) {
  const sh = getSheet_();
  sh.deleteRow(findRow_(sh, id));
}

/* ---------- 資料檢查 ---------- */
function clean_(src, isNew) {
  const t = {};
  ['title', 'description', 'project', 'assignee', 'blockedReason'].forEach(function (k) {
    t[k] = String(src[k] === undefined || src[k] === null ? '' : src[k]).trim().slice(0, MAX_LEN[k]);
  });
  if (!t.title) throw new Error('任務名稱不能空白');
  if (!t.project) t.project = '未分類';
  if (!t.assignee) t.assignee = '未指派';
  t.priority = PRIORITIES.indexOf(src.priority) >= 0 ? src.priority : '中';
  t.status = STATUSES.indexOf(src.status) >= 0 ? src.status : '未開始';
  const due = String(src.due || '').trim();
  if (due && !/^\d{4}-\d{2}-\d{2}$/.test(due)) throw new Error('期限格式要是 YYYY-MM-DD');
  t.due = due;
  t.esg = ESG.indexOf(src.esg) >= 0 ? src.esg : '';
  t.order = Number(src.order) || 0;
  t.checklist = parseList_(src.checklist).slice(0, 20).map(function (c) {
    return { text: String(c.text || '').trim().slice(0, 60), done: c.done === true };
  }).filter(function (c) { return c.text; });
  return t;
}

// 子任務在試算表裡存成 JSON 文字：[{"text":"...","done":true}]
function parseList_(v) {
  if (Array.isArray(v)) return v.filter(function (c) { return c && typeof c === 'object'; });
  if (!v) return [];
  try {
    const a = JSON.parse(v);
    return Array.isArray(a) ? a.filter(function (c) { return c && typeof c === 'object'; }) : [];
  } catch (e) { return []; }
}

function toCell_(v) {
  if (Array.isArray(v)) return v.length ? JSON.stringify(v) : '';
  return safe_(v);
}

// 開頭是 = + - @ 的文字前面加 '，避免被試算表當成公式
function safe_(v) {
  if (typeof v === 'string' && /^[=+\-@]/.test(v)) return "'" + v;
  return v;
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ---------- 範例資料 ---------- */
function seed_() {
  if (readAll_().length > 0) return 0;
  const d = function (n) {
    const x = new Date(); x.setDate(x.getDate() + n);
    return Utilities.formatDate(x, tz_(), 'yyyy-MM-dd');
  };
  const ago = function (n) { const x = new Date(); x.setDate(x.getDate() - n); return x.toISOString(); };
  const demo = [
    { title: "盤點範疇一、二排放源", project: "年度碳盤查", assignee: "Clair", priority: "高", due: d(-1), status: "進行中", esg: "E", description: "鍋爐、公務車、冷媒、外購電力逐項列出活動數據來源。", checklist: [{ text: "鍋爐用油", done: true }, { text: "公務車油單", done: true }, { text: "冷媒填充紀錄", done: false }, { text: "外購電力", done: false }] },
    { title: "收集 12 月電費單", project: "年度碳盤查", assignee: "Amy", priority: "中", due: d(1), status: "未開始", esg: "E" },
    { title: "確認排放係數版本", project: "年度碳盤查", assignee: "Clair", priority: "中", due: d(3), status: "待審核", esg: "E" },
    { title: "撰寫查證前內部稽核報告", project: "年度碳盤查", assignee: "Clair", priority: "高", due: d(8), status: "未開始", esg: "G" },
    { title: "資料清理與缺值處理", project: "機器學習模型開發", assignee: "Clair", priority: "高", due: d(-3), status: "已完成", description: "移除重複列、補缺值、處理離群值。", completedAt: ago(2) },
    { title: "特徵工程與特徵選擇", project: "機器學習模型開發", assignee: "Clair", priority: "高", due: d(0), status: "進行中", checklist: [{ text: "相關係數矩陣", done: true }, { text: "VIF 共線性檢查", done: true }, { text: "特徵重要度排序", done: false }] },
    { title: "模型訓練：XGBoost 與 LightGBM", project: "機器學習模型開發", assignee: "Ken", priority: "高", due: d(2), status: "進行中" },
    { title: "交叉驗證與超參數調整", project: "機器學習模型開發", assignee: "Ken", priority: "中", due: d(4), status: "未開始", checklist: [{ text: "5 折交叉驗證", done: false }, { text: "網格搜尋", done: false }, { text: "比較 AUC 與 F1", done: false }] },
    { title: "測試集評估與混淆矩陣", project: "機器學習模型開發", assignee: "Clair", priority: "中", due: d(6), status: "未開始" },
    { title: "上線預測 API 與監控", project: "機器學習模型開發", assignee: "Ken", priority: "低", due: d(11), status: "未開始", esg: "G" },
    { title: "準備 40 題稽核問答資料集", project: "LLM 微調", assignee: "Clair", priority: "高", due: d(-4), status: "已完成", esg: "G", completedAt: ago(3) },
    { title: "SFT 加 QLoRA 微調訓練", project: "LLM 微調", assignee: "Clair", priority: "高", due: d(2), status: "進行中", checklist: [{ text: "設定 LoRA 參數", done: true }, { text: "Colab GPU 訓練", done: false }, { text: "存成 adapter", done: false }] },
    { title: "DPO 偏好資料標註", project: "LLM 微調", assignee: "Joy", priority: "中", due: d(5), status: "未開始" },
    { title: "幻覺測試與自動評分", project: "LLM 微調", assignee: "Joy", priority: "中", due: d(9), status: "未開始", esg: "G" },
    { title: "年報 PDF 切塊與向量化", project: "RAG 知識庫問答", assignee: "Amy", priority: "中", due: d(-2), status: "已完成", esg: "G", completedAt: ago(1) },
    { title: "比較 Chroma 與 Qdrant 檢索效果", project: "RAG 知識庫問答", assignee: "Clair", priority: "中", due: d(1), status: "待審核" },
    { title: "問答結果寄信與 LINE 投放", project: "RAG 知識庫問答", assignee: "Amy", priority: "中", due: d(3), status: "進行中", blockedReason: "等寄信服務的網域驗證通過" },
    { title: "需求訪談紀錄定稿", project: "客戶系統導入", assignee: "Clair", priority: "高", due: d(-3), status: "已完成", completedAt: ago(1) },
    { title: "舊資料轉檔測試", project: "客戶系統導入", assignee: "Amy", priority: "緊急", due: d(0), status: "進行中", blockedReason: "等客戶開放舊系統匯出權限", checklist: [{ text: "欄位對照表", done: true }, { text: "試轉 100 筆", done: false }, { text: "比對差異報告", done: false }] },
    { title: "上線切換計畫審核", project: "客戶系統導入", assignee: "Clair", priority: "高", due: d(7), status: "未開始", esg: "G" },
    { title: "流浪貓剪耳影像標註", project: "影像辨識", assignee: "Joy", priority: "高", due: d(-1), status: "進行中", esg: "S", description: "標出已剪耳與未剪耳，作為 TNR 辨識的訓練資料。", checklist: [{ text: "收集照片", done: true }, { text: "框選耳朵", done: false }, { text: "切分訓練與驗證集", done: false }] },
    { title: "YOLO 模型訓練與驗證", project: "影像辨識", assignee: "Ken", priority: "中", due: d(4), status: "未開始", esg: "S" },
    { title: "監視器串流即時辨識", project: "影像辨識", assignee: "Ken", priority: "低", due: d(10), status: "未開始" },
    { title: "首頁視覺定稿", project: "品牌官網改版", assignee: "Joy", priority: "中", due: d(2), status: "待審核" },
    { title: "手機版排版調整", project: "品牌官網改版", assignee: "Joy", priority: "低", due: d(5), status: "進行中" }
  ];
  const order = {};
  demo.forEach(function (t) {
    order[t.status] = (order[t.status] || 0) + 1000;
    t.order = order[t.status];
    createTask_(t);
  });
  return demo.length;
}

/** 在 Apps Script 編輯器選這個函式按「執行」，可先建立工作表並授權。 */
function setup() {
  getSheet_();
  Logger.log('工作表「' + SHEET_NAME + '」已準備好，目前有 ' + readAll_().length + ' 筆任務。');
}
