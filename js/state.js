// 各模組共用的執行狀態（集中放一個物件，避免每個檔各存一份、互相不同步）

export const S = {
  histSize: 3,

  liveSession:   null,
  audioContext:  null,
  processor:     null,
  micStream:     null,
  running:       false,
  timerInterval: null,
  wakeLock:      null,

  sessionStart:      0,
  totalInputTok:     0,
  totalOutputTok:    0,
  origBuffer:        '',
  transBuffer:       '',
  segFlushTimer:     null,
  currentCostTwd:    0,      // 費用累加用的其他欄位由 cost.js 的 resetCost 建立
  costLimitTwd:      0,
  autoStoppedByCost: false,
  audioChunkCount:   0,
  silentChunkCount:  0,
  lastAudioLevel:    0,
  lastAudioAt:       0,      // 最近一次有聲音進來的時間（不管大小聲）
  micOpened:         false,  // 本次翻譯是否成功開過麥克風
  micTries:          0,      // 麥克風中斷後試了幾次
  micRetryAt:        0,
  lastInputAt:       0,
  lastOutputAt:      0,
  captionHoldMs:     12000,
  lastImmediateOriginal:   '',
  lastImmediateTranslated: '',

  // 字幕歷史佇列：index 0 = 最新
  origHistQueue:  [],
  transHistQueue: [],

  // 逐字稿、熱切換
  transcript:        null,   // 這一場：{ id, date, start, downloaded, entries: [{ time, orig, trans }] }，見 transcript.js
  targetLang:        'zh-Hant',
  modelKey:          'translate',   // 'translate'、舊版 'translate35' 或備援 'live'，見 config.js MODELS
  hotswapTimer:      null,
  hotswapIntervalMs: 0,
  currentAi:         null,
  currentConfig:     null,

  // 斷線自動接回
  connId:            0,      // 目前有效的連線編號
  setupOk:           false,  // 這條連線是否已完成設定
  setupAt:           0,      // 完成設定的時間，用來判斷連線穩不穩
  stallSecs:         0,      // 聲音連續幾秒送不出去
  everConnected:     false,  // 本次翻譯是否至少成功接上過一次
  extendedOff:       false,  // 模型不支援延長對話設定時改 true
  resumeHandle:      null,   // 伺服器給的接續碼
  reconnectAttempts: 0,
  pausedAt:          0,      // 重連失敗暫停的時間點；0 = 沒有暫停
  lastErrorMsg:      '',

  lastArtistValue: '__MAMAMOO__',
};

export const $ = id => document.getElementById(id);

export function setStatus(msg, type = '') {
  const el = $('status');
  el.textContent = msg;
  el.className   = 'status ' + type;
}
export function showError(msg) {
  const b = $('errorBox');
  b.textContent   = msg;
  b.style.display = 'block';
}
export function hideError() { $('errorBox').style.display = 'none'; }
