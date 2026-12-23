// 麥克風：收音 → 轉成 16kHz PCM → 送給 Gemini；中斷時自動恢復

import { S, $, showError, hideError } from './state.js?v=21';

const STALE_MS     = 2000;    // 這麼久沒有新聲音進來，就當成麥克風中斷（正常每秒約 20 次）
const RETRY_MS     = 3000;    // 恢復失敗後隔多久再試；每次加倍
const RETRY_MAX_MS = 15000;
const MIC_ERROR    = '麥克風暫時打不開，會自動再試；一直沒恢復請按停止再重新開始：';

let opening = null;   // 正在開麥克風的那一次；同一時間只准一個

function nextPow2(n) { return Math.pow(2, Math.round(Math.log2(n))); }

// 開麥克風。已經有一次正在開，就等同一次的結果，不會開出兩個
export function startMic() {
  if (!opening) opening = openMic().finally(() => { opening = null; });
  return opening;
}

async function openMic() {
  const useNoiseSuppression = $('noiseSuppression').value === 'true';
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: useNoiseSuppression }
  });
  // 等待期間（例如允許麥克風的視窗還開著）使用者已按停止：立刻關掉
  if (!S.running || S.draining) { stream.getTracks().forEach(t => t.stop()); return; }

  S.micStream    = stream;
  S.audioContext = new (window.AudioContext || window.webkitAudioContext)();
  resumeAudio();

  const nativeRate = S.audioContext.sampleRate;
  const source     = S.audioContext.createMediaStreamSource(S.micStream);
  const bufferSize = nextPow2(Math.round(nativeRate * 0.06));
  S.processor      = S.audioContext.createScriptProcessor(bufferSize, 1, 1);

  S.processor.onaudioprocess = (e) => {
    S.lastAudioAt = Date.now();
    if (!S.liveSession || !S.running) return;
    const f32 = e.inputBuffer.getChannelData(0);
    S.audioChunkCount++;

    let samples = f32;
    if (nativeRate !== 16000) {
      const ratio  = nativeRate / 16000;
      const newLen = Math.round(f32.length / ratio);
      samples = new Float32Array(newLen);
      for (let i = 0; i < newLen; i++)
        samples[i] = f32[Math.min(Math.round(i * ratio), f32.length - 1)];
    }

    const i16 = new Int16Array(samples.length);
    let peak = 0;
    for (let i = 0; i < samples.length; i++) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      peak = Math.max(peak, Math.abs(s));
      i16[i] = s < 0 ? s * 0x8000 : s * 0x7FFF;
    }
    S.lastAudioLevel = peak;
    if (peak < 0.003) S.silentChunkCount++;

    const bytes = new Uint8Array(i16.buffer);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    try {
      S.liveSession.sendRealtimeInput({ audio: { data: btoa(bin), mimeType: 'audio/pcm;rate=16000' } });
      S.audioSentSecs += samples.length / 16000;
    } catch (_) {}
  };

  source.connect(S.processor);
  S.processor.connect(S.audioContext.destination);
  S.micOpened      = true;
  S.lastAudioAt    = Date.now();
  S.lastAudioLevel = 0;
}

// 不等待結果：來電期間 iPhone 可能一直不回覆，等下去會卡住後面的恢復
function resumeAudio() {
  if (S.audioContext && S.audioContext.state !== 'running') S.audioContext.resume()?.catch?.(() => {});
}

const micTrack = () => S.micStream?.getTracks?.()[0];
const isEnded  = () => micTrack()?.readyState === 'ended';

// 麥克風目前的狀況，給狀態燈號用：opening 開啟中／ok 正常／broken 中斷
export function micState() {
  if (!S.micOpened) return 'opening';
  const track = micTrack();
  const ok = track && !isEnded() && !track.muted
    && S.audioContext?.state === 'running'
    && Date.now() - S.lastAudioAt <= STALE_MS;
  return ok ? 'ok' : 'broken';
}

async function reopenMic() {
  stopMic();
  try { await startMic(); }
  catch (err) { if (S.running) showError(MIC_ERROR + err.message); }
}

// iPhone 鎖屏、切 App、來電後，系統會暫停錄音或結束麥克風音軌；
// 回到前景、連線接回時呼叫這裡，暫停的叫醒、結束的重開
export async function ensureMic() {
  if (!S.running || opening || !S.micStream) return;
  if (isEnded()) await reopenMic();
  else resumeAudio();
}

// 每秒檢查一次：來電、藍牙耳機斷線時網頁可能一直在前景，不會有其他事件通知
export function watchMic() {
  if (!S.running || S.draining || opening) return;
  const state = micState();
  if (state === 'opening') return;
  if (state === 'ok') {
    S.micTries = 0;
    S.micRetryAt = 0;
    if ($('errorBox').textContent.startsWith(MIC_ERROR)) { hideError(); $('errorBox').textContent = ''; }
    return;
  }
  if (document.visibilityState !== 'visible' || Date.now() < S.micRetryAt) return;
  S.micTries++;
  S.micRetryAt = Date.now() + Math.min(RETRY_MS * 2 ** (S.micTries - 1), RETRY_MAX_MS);

  // 先試著叫醒，叫不醒才重開；被系統靜音（通話中）通常會自己恢復，多等一輪
  const patience = micTrack()?.muted ? 2 : 1;
  if (!S.micStream || isEnded() || S.micTries > patience) reopenMic();
  else resumeAudio();
}

// 送一小段安靜的聲音：停止收尾時麥克風已關，Google 要繼續收到聲音才會把剩下的翻譯傳回來
export function sendSilence(ms) {
  try {
    const bytes = '\0'.repeat(Math.round(16 * ms) * 2);   // 16kHz、每個取樣 2 位元組
    S.liveSession?.sendRealtimeInput({ audio: { data: btoa(bytes), mimeType: 'audio/pcm;rate=16000' } });
    S.audioSentSecs += ms / 1000;
  } catch (_) {}
}

export function stopMic() {
  if (S.processor)    { try { S.processor.disconnect(); } catch(_){} S.processor = null; }
  if (S.audioContext) { try { S.audioContext.close(); }   catch(_){} S.audioContext = null; }
  if (S.micStream)    { S.micStream.getTracks().forEach(t => t.stop()); S.micStream = null; }
}
