// ===== 部署前只需要改這個檔案 =====
window.APP_CONFIG = {
  // Apps Script「網頁應用程式」部署後的網址（結尾是 /exec）
  API_URL: 'https://script.google.com/macros/s/AKfycbyEDRirrH3nfS6njJVYt9yM1BfUlH3gpaVZfTmURQkkXcPC_Nw53lE1eU35eGrwVQdw/exec',

  COMPANY_NAME: '力山工業股份有限公司',
  APP_TITLE: '外部人員入場管理',

  // 危害告知事項：請改成與 Google 表單上相同的文字（每一行一點）
  HAZARD_NOTICE: [
    '廠區內有堆高機、車輛往來，請走人行道並注意行車動線。',
    '生產區域有沖壓、轉動機械，未經許可不得進入或觸碰設備。',
    '進入施工或生產區域須依規定配戴安全帽、安全鞋等防護具。',
    '廠區全面禁菸，僅限於指定吸菸區吸菸。',
    '動火、高處、局限空間等危險作業，須事先申請許可。',
    '發生緊急狀況請聽從廣播與現場人員指示，至集合點集合。',
    '入廠期間請配戴核發之證件，離場時歸還警衛室。',
  ],
};
