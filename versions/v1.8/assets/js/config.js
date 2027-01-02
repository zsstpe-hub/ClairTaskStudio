/* 部署好 Apps Script 後，可以把網址填在這裡，所有人打開網頁就會直接連到你的試算表。
 * 也可以不改這個檔，在網頁右上角「示範模式」裡貼上網址（只存在自己的瀏覽器）。 */
window.TASKBOARD_CONFIG = {
  API_URL: 'https://script.google.com/macros/s/AKfycbwwafTzvyZ6rLvsd2GleyNdBL_mLL3kbRrQ_HVteYxh_woPc1IPY08rwceycIlJhLF-/exec',

  // 專案顯示順序（專案清單和專案花園都照這個順序）。沒列在這裡的新專案會排在最後。
  PROJECT_ORDER: ['年度碳盤查', '機器學習模型開發', 'LLM 微調', 'RAG 知識庫問答',
                  '客戶系統導入', '影像辨識', '品牌官網改版']
};
