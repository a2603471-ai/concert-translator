// 連線管理：建立 Gemini Live 連線、斷線自動接回、熱切換
//
// 為什麼需要：Google 規定每條連線約 10 分鐘就會被切斷，純語音對話最長 15 分鐘。
// 以前一斷線就整個停止；現在改成自動接回，並用「接續碼」(resumption handle) 延續同一段對話。
//
// 每次連線都有編號 connId。只有「編號等於目前 S.connId」的連線算數：
// 舊連線事後才送來的訊息、斷線通知、或晚一步才接通，一律忽略並關掉，
// 避免「新連線已接上，舊連線又把它蓋掉／把翻譯停掉」。

import { S, $, setStatus, showError } from './state.js?v=22';
import { MODELS } from './config.js?v=22';
import { handleMessage } from './session.js?v=22';
import { startContext } from './cost.js?v=22';
import { startMic, ensureMic } from './mic.js?v=22';

const MAX_RECONNECT    = 10;      // 連續失敗幾次才放棄（約 1 分鐘）
const SETUP_TIMEOUT_MS = 15000;   // 連線打開後超過這麼久還沒完成設定，視為斷線
const STABLE_MS        = 10000;   // 接上後撐過這麼久才算穩定，失敗次數才歸零
const STALL_BYTES      = 200000;  // 還沒送出去的聲音累積到這麼多（約 4～5 秒）
const STALL_SECS       = 5;       // 而且連續這麼多秒都沒消化，視為網路卡住
const EXTENDED = { contextWindowCompression: { slidingWindow: {} } };  // 模型若不支援會自動退回

function buildConfig(useHandle) {
  const cfg = { ...S.currentConfig };
  if (!S.extendedOff) {
    const model = MODELS[S.modelKey] || MODELS.translate;
    cfg.contextWindowCompression = model.compression || EXTENDED.contextWindowCompression;
    cfg.sessionResumption = (useHandle && S.resumeHandle) ? { handle: S.resumeHandle } : {};
  }
  return cfg;
}

function onMessageFor(id) {
  return (message) => {
    if (id !== S.connId || !S.running) return;
    if (message.setupComplete) {
      S.setupOk = true;
      S.setupAt = Date.now();
      S.everConnected = true;
      setStatus('● 翻譯中', 'active');
      ensureMic();   // iPhone 從背景回來時，麥克風可能已被系統暫停
    }
    const upd = message.sessionResumptionUpdate;
    if (upd?.resumable && upd.newHandle) S.resumeHandle = upd.newHandle;
    if (message.goAway) { reconnect('goAway', true); return; }  // 伺服器預告要斷線，先主動換線
    handleMessage(message);
  };
}

function onCloseFor(id) {
  return (e) => {
    if (id !== S.connId || !S.running) return;
    const reason = e?.reason || S.lastErrorMsg || '';
    S.lastErrorMsg = '';

    // 舊版 3.5 已下架：自動換回新版再連（網路差、Key 錯誤不算，不會誤切）
    if (!S.setupOk && S.modelKey === 'translate35' && isModelGone(reason)) {
      switchToNewModel();
      return;
    }
    // 第一次連線就在設定階段被拒：多半是模型不支援延長設定 → 退回基本設定再試一次
    if (!S.setupOk && !S.everConnected && !S.extendedOff) {
      S.extendedOff = true;
      reconnect('fallback', false);
      return;
    }
    // 從沒成功連上過：通常是 Key 或模型有問題，重試也沒用
    if (!S.setupOk && !S.everConnected) {
      failAndStop('連線失敗' + (reason ? `：${reason}` : '（請確認 API Key 是否正確）'));
      return;
    }
    reconnect('closed', true, reason);
  };
}

// 把 Google 的英文原因換成看得懂的說明；認不出來就照原文顯示
const REASONS = [
  [/quota|RESOURCE_EXHAUSTED|spend|billing/i,          'Google 額度用完或達到花費上限'],
  [/API.?key|PERMISSION_DENIED|UNAUTHENTICATED/i,      'API Key 有問題'],
  [/inactivity/i,                                      '太久沒有送出聲音'],
];
const reasonText = reason => REASONS.find(([pattern]) => pattern.test(reason))?.[1] || reason;

function failAndStop(msg) {
  showError(msg);
  setStatus('連線中斷', 'error');
  // 曾經連上過：保留這一場，讓使用者按大按鈕接續；從沒連上過就直接停止
  if (S.everConnected) window.pauseTranslation();
  else window.stopTranslation();
}

// Google 對不存在的模型會回「models/xxx is not found for API version…」
function isModelGone(reason) {
  return /NOT_FOUND|models?\/\S+ is not found|no longer available/i.test(reason || '');
}

function switchToNewModel() {
  S.modelKey = 'translate';
  $('modelChoice').value = 'translate';
  localStorage.setItem('model_choice', 'translate');
  S.extendedOff  = false;
  S.resumeHandle = null;   // 舊模型的接續碼不能給新模型用
  showError('舊版 3.5 已經不能用，已自動換回「翻譯專用（建議）」。');
  reconnect('fallback', false);
}

// ── 建立連線 ──────────────────────────────────────────────────────────────
// 回傳連線物件；若等待期間已過期（有更新的連線、或使用者按了停止）就關掉並回傳 null
export async function connectSession(useHandle) {
  const id = ++S.connId;
  S.setupOk = false;
  // 沒帶接續碼＝全新對話，前文從 0 開始累積
  startContext(!!(useHandle && S.resumeHandle && !S.extendedOff));

  // 看門狗：網路差時可能「連線打開了，但設定一直沒完成」，卡住就當成斷線處理
  setTimeout(() => {
    if (id === S.connId && S.running && !S.setupOk) onCloseFor(id)({ reason: '連線逾時' });
  }, SETUP_TIMEOUT_MS);

  const session = await S.currentAi.live.connect({
    model: (MODELS[S.modelKey] || MODELS.translate).id,
    config: buildConfig(useHandle),
    callbacks: {
      onopen: async () => {
        if (id !== S.connId || !S.running || S.micStream) return;
        try { await startMic(); }
        catch (err) {
          // 已經停止就不用處理；本來開得起來的話，由 watchMic 每隔幾秒再試，不停掉翻譯
          if (!S.running || S.micOpened) return;
          showError('麥克風錯誤：' + err.message);
          setStatus('麥克風失敗', 'error');
          window.stopTranslation();
        }
      },
      onmessage: onMessageFor(id),
      onerror:   (e) => { if (id === S.connId) S.lastErrorMsg = e?.message || ''; },
      onclose:   onCloseFor(id),
    }
  });

  if (id !== S.connId || !S.running) {
    try { session.close(); } catch (_) {}
    return null;
  }
  return session;
}

// ── 重連（斷線、伺服器預告、熱切換共用）──────────────────────────────────
// useHandle=true：帶接續碼，延續原本的對話；false：開一段全新對話
export async function reconnect(kind, useHandle, reason = '') {
  if (!S.running || !S.currentAi) return;
  if (S.draining) { window.stopTranslation(); return; }   // 收尾時斷線：不重連，直接結束

  if (S.setupOk && Date.now() - S.setupAt >= STABLE_MS) S.reconnectAttempts = 0;
  S.setupOk = false;
  S.stallSecs = 0;

  const oldSession = S.liveSession;
  S.liveSession = null;              // 讓麥克風暫停送資料
  const myId = ++S.connId;           // 舊連線之後的通知全部作廢
  try { oldSession?.close(); } catch(_) {}

  let delay = 300;
  if (kind === 'closed') {
    if (!reason && navigator.onLine === false) reason = '手機沒有網路';
    S.reconnectAttempts++;
    if (S.reconnectAttempts > MAX_RECONNECT) {
      const text = reasonText(reason);
      const raw  = text === reason ? '' : `（${reason}）`;
      failAndStop(`連線中斷，自動重連 ${MAX_RECONNECT} 次都失敗` + (reason ? `：${text}${raw}` : '，請檢查網路'));
      return;
    }
    // 接續碼可能失效：連續失敗超過 2 次就改開全新對話
    if (S.reconnectAttempts > 2) S.resumeHandle = null;
    delay = Math.min(500 * 2 ** (S.reconnectAttempts - 1), 8000);
    setStatus(`斷線，自動重連中（第 ${S.reconnectAttempts} 次）…` + (reason ? `原因：${reasonText(reason).slice(0, 60)}` : ''), '');
  } else if (kind !== 'fallback') {
    setStatus('重連中…', '');
  }

  await new Promise(r => setTimeout(r, delay));
  if (!S.running || S.connId !== myId) return;   // 等待期間被停止，或另一個重連已接手

  try {
    const session = await connectSession(useHandle);
    if (session) S.liveSession = session;
  } catch (err) {
    if (S.running && S.connId === myId + 1) reconnect('closed', useHandle, err.message);
  }
}

// ── 熱切換重連（防延遲：定時開一段全新對話）────────────────────────────────
export function hotswapReconnect() {
  S.resumeHandle = null;   // 刻意開新對話，舊接續碼不再使用
  return reconnect('hotswap', false);
}

// ── 主動換線：不等瀏覽器慢慢發現斷線 ──────────────────────────────────────
// 手機回報沒網路：馬上進入重連；網路回來：不等下一輪，立刻接回
window.addEventListener('offline', () => {
  if (S.running && S.liveSession) reconnect('closed', true, '手機沒有網路');
});
window.addEventListener('online', () => {
  if (!S.running || !S.everConnected) return;
  S.reconnectAttempts = 0;
  reconnect('online', true);
});

// 每秒檢查一次：看起來還連著，但聲音一直送不出去。
// 只看「有沒有送出去」，不看有沒有字幕，所以安靜或唱歌時不會誤判
export function watchUplink() {
  const waiting = S.liveSession?.conn?.ws?.bufferedAmount || 0;
  S.stallSecs   = waiting > STALL_BYTES ? S.stallSecs + 1 : 0;
  if (S.running && S.stallSecs >= STALL_SECS) reconnect('closed', true, '聲音送不出去，網路可能卡住');
}
