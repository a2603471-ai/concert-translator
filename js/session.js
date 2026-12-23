// 翻譯進行中：處理伺服器訊息、費用計算、狀態燈號、防螢幕熄滅
// （建立連線與斷線重連在 connection.js）

import { S, $, setStatus, showError } from './state.js?v=18';
import { isPunctEnd, scheduleSegmentFlush, flushSegment, updateImmediateCaption } from './captions.js?v=18';
import { ensureMic, micState } from './mic.js?v=18';
import { addUsage, estimateTwd } from './cost.js?v=18';
import { cleanCaption } from './clean-text.js?v=18';

// ── 狀態燈號 ──────────────────────────────────────────────────────────────
function updateStatusLights() {
  if (!S.running) return;
  const mic    = micState();
  const micTxt = mic === 'broken'  ? '<span class="warn">⚠️ 麥克風中斷，恢復中</span>'
               : mic === 'opening' ? '🎤 麥克風開啟中'
               : S.lastAudioLevel > 0.003 ? '🎤 有聲音' : '🔇 麥克風太安靜';

  let transTxt, isWarn = false;
  if (!S.lastOutputAt) {
    transTxt = '📡 等待翻譯…';
  } else {
    const secs = Math.round((Date.now() - S.lastOutputAt) / 1000);
    if (secs > 10) { transTxt = `⚠️ 超過 ${secs} 秒沒有翻譯`; isWarn = true; }
    else           { transTxt = `📨 翻譯 ${secs} 秒前`; }
  }

  $('statusLights').innerHTML =
    `${micTxt}&nbsp;&nbsp;｜&nbsp;&nbsp;<span${isWarn ? ' class="warn"' : ''}>${transTxt}</span>`;
}

// ── Cost display ──────────────────────────────────────────────────────────
// checks：每秒順便做的檢查（麥克風、網路）
export function startTimer(checks = []) {
  S.timerInterval = setInterval(() => { refreshCost(); checks.forEach(check => check()); }, 1000);
}
export function stopTimer()  { clearInterval(S.timerInterval); S.timerInterval = null; }

function refreshCost() {
  const secs = Math.floor((Date.now() - S.sessionStart) / 1000);
  const mm   = String(Math.floor(secs / 60)).padStart(2, '0');
  const ss   = String(secs % 60).padStart(2, '0');

  const tokTotal = S.totalInputTok + S.totalOutputTok;   // 只當參考顯示，算法見 cost.js
  S.currentCostTwd = estimateTwd(secs);
  let costStr = `${mm}:${ss} ｜ 付費估算 ≈ NT$${S.currentCostTwd.toFixed(2)}`;
  if (tokTotal > 0) costStr += `（Google 回報 ${tokTotal.toLocaleString()} tokens）`;
  $('costDisplay').textContent = costStr;
  updateStatusLights();
  enforceCostLimit();
}

function enforceCostLimit() {
  if (!S.running || S.autoStoppedByCost || S.costLimitTwd <= 0) return;
  if (S.currentCostTwd < S.costLimitTwd) return;
  S.autoStoppedByCost = true;
  showError(`已達費用上限 NT$${S.costLimitTwd}，已自動停止。實際費用仍以 Google AI Studio 帳單為準。`);
  setStatus('費用上限停止', 'error');
  window.stopTranslation();
}

// ── Wake Lock ─────────────────────────────────────────────────────────────
export async function requestWakeLock() {
  if (!('wakeLock' in navigator)) return;
  if (S.wakeLock && !S.wakeLock.released) return;   // 離開網頁時系統會自動作廢，作廢的要重新申請
  try {
    S.wakeLock = await navigator.wakeLock.request('screen');
    if (!S.running) await releaseWakeLock();        // 申請期間已按停止
  } catch (_) {}
}
export async function releaseWakeLock() {
  if (!S.wakeLock) return;
  try { await S.wakeLock.release(); } catch (_) {}
  S.wakeLock = null;
}

// 回到前景時：重新申請 Wake Lock，並檢查麥克風是否被 iPhone 暫停
document.addEventListener('visibilitychange', async () => {
  if (!S.running || document.visibilityState !== 'visible') return;
  S.lastAudioAt = Date.now();   // 離開期間沒聲音是正常的，回來後重新計時
  ensureMic();
  await requestWakeLock();
});

// ── Session callbacks ─────────────────────────────────────────────────────
export function handleMessage(message) {
  addUsage(message);
  if (message.usageMetadata) {
    refreshCost();
    if (!S.running) return;   // 剛好達到費用上限而停止，這則訊息不再處理
  }

  const content = message.serverContent;
  if (!content) return;

  // 先清理再比對、顯示、存逐字稿；整段只有「。」時清完是空的，不拿來蓋掉畫面上的字幕
  const outputText = cleanCaption(content.outputTranscription?.text, S.targetLang);

  if ($('aiSegment').checked) {
    let contentChanged = false;
    const inputText  = content.inputTranscription?.text;
    if (inputText  && inputText  !== S.origBuffer)  { S.origBuffer  = inputText;  S.lastInputAt  = Date.now(); contentChanged = true; }
    if (outputText && outputText !== S.transBuffer) { S.transBuffer = outputText; S.lastOutputAt = Date.now(); contentChanged = true; }

    if (contentChanged) {
      if (S.origBuffer)  { const el = $('originalText');   el.textContent = S.origBuffer;  el.classList.add('partial'); }
      if (S.transBuffer) { const el = $('translatedText'); el.textContent = S.transBuffer; el.classList.add('partial'); }
      scheduleSegmentFlush(isPunctEnd(S.transBuffer) || isPunctEnd(S.origBuffer));
    }
    if (content.turnComplete) { clearTimeout(S.segFlushTimer); S.segFlushTimer = null; flushSegment(); }
  } else {
    if (content.inputTranscription?.text)  { S.lastInputAt  = Date.now(); updateImmediateCaption('original',   content.inputTranscription.text); }
    if (outputText) { S.lastOutputAt = Date.now(); updateImmediateCaption('translated', outputText); }
  }
}
