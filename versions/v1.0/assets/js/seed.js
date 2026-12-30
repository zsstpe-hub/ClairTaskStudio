/* 示範模式的範例任務（和後端 seed 相同），期限以今天為基準往前後推。 */
window.TB = window.TB || {};
TB.makeSeed = function () {
  function d(n) {
    var x = new Date(); x.setDate(x.getDate() + n);
    return TB.iso(x);
  }
  function ago(n) { var x = new Date(); x.setDate(x.getDate() - n); return x.toISOString(); }
  var list = [
    { title: '盤點範疇一、二排放源', project: '年度碳盤查', assignee: 'Clair', priority: '高', due: d(-1), status: '進行中', esg: 'E',
      description: '鍋爐、公務車、冷媒、外購電力逐項列出活動數據來源。',
      checklist: [{ text: '鍋爐用油', done: true }, { text: '公務車油單', done: true }, { text: '冷媒填充紀錄', done: false }, { text: '外購電力', done: false }] },
    { title: '收集 12 月電費單', project: '年度碳盤查', assignee: 'Amy', priority: '中', due: d(1), status: '未開始', esg: 'E' },
    { title: '確認排放係數版本', project: '年度碳盤查', assignee: 'Clair', priority: '中', due: d(3), status: '待審核', esg: 'E' },
    { title: '撰寫查證前內部稽核報告', project: '年度碳盤查', assignee: 'Clair', priority: '高', due: d(6), status: '未開始', esg: 'G' },
    { title: '需求訪談紀錄定稿', project: '客戶系統導入', assignee: 'Clair', priority: '高', due: d(-3), status: '已完成', completedAt: ago(1) },
    { title: '舊資料轉檔測試', project: '客戶系統導入', assignee: 'Ken', priority: '緊急', due: d(0), status: '進行中',
      blockedReason: '等客戶開放舊系統匯出權限',
      checklist: [{ text: '欄位對照表', done: true }, { text: '試轉 100 筆', done: false }, { text: '比對差異報告', done: false }] },
    { title: '使用者教育訓練教材', project: '客戶系統導入', assignee: 'Joy', priority: '中', due: d(4), status: '未開始', esg: 'S' },
    { title: '上線切換計畫審核', project: '客戶系統導入', assignee: 'Clair', priority: '高', due: d(8), status: '未開始', esg: 'G' },
    { title: '首頁視覺定稿', project: '品牌官網改版', assignee: 'Joy', priority: '中', due: d(2), status: '待審核' },
    { title: '手機版排版調整', project: '品牌官網改版', assignee: 'Ken', priority: '低', due: d(5), status: '進行中' },
    { title: '永續專區文案', project: '品牌官網改版', assignee: 'Amy', priority: '中', due: d(9), status: '未開始', esg: 'E' },
    { title: '職安教育訓練排課', project: '員工職安訓練', assignee: 'Amy', priority: '中', due: d(1), status: '進行中', esg: 'S' },
    { title: '更新緊急應變演練流程', project: '員工職安訓練', assignee: 'Clair', priority: '高', due: d(-2), status: '進行中', esg: 'S' },
    { title: '新人安全須知簽收', project: '員工職安訓練', assignee: 'Joy', priority: '低', due: d(-4), status: '已完成', esg: 'S', completedAt: ago(2) }
  ];
  var order = {}, now = new Date().toISOString();
  return list.map(function (t, i) {
    order[t.status] = (order[t.status] || 0) + 1000;
    return Object.assign({ id: 'd_' + (i + 1), description: '', checklist: [], esg: '', blockedReason: '',
      order: order[t.status], createdAt: now, updatedAt: now, completedAt: '' }, t);
  });
};
