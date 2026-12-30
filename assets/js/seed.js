/* 示範模式的範例任務（和後端 seed 相同），期限以今天為基準往前後推。 */
window.TB = window.TB || {};
TB.makeSeed = function () {
  function d(n) {
    var x = new Date(); x.setDate(x.getDate() + n);
    return TB.iso(x);
  }
  function ago(n) { var x = new Date(); x.setDate(x.getDate() - n); return x.toISOString(); }
  var list = [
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
  var order = {}, now = new Date().toISOString();
  return list.map(function (t, i) {
    order[t.status] = (order[t.status] || 0) + 1000;
    return Object.assign({ id: 'd_' + (i + 1), description: '', checklist: [], esg: '', blockedReason: '',
      order: order[t.status], createdAt: now, updatedAt: now, completedAt: '' }, t);
  });
};
