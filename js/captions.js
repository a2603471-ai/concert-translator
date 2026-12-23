// 字幕顯示：目前句、歷史佇列（組句在 sentence.js，逐字稿在 transcript.js）

import { S, $ } from './state.js?v=20';
import { MAX_HIST_SIZE } from './config.js?v=20';

// ── 字幕大小、隱藏原文 ────────────────────────────────────────────────────
const SCALE_MIN = 0.8, SCALE_MAX = 2.0;

function applyCapScale(v) {
  document.documentElement.style.setProperty('--cap-scale', v);
}
window.changeCapScale = function(dir) {
  const cur  = Number(localStorage.getItem('cap_scale') || 1);
  const next = Math.min(SCALE_MAX, Math.max(SCALE_MIN, Math.round((cur + dir * 0.1) * 10) / 10));
  localStorage.setItem('cap_scale', next);
  applyCapScale(next);
};
function applyHideOrig(hide) {
  $('captions').classList.toggle('hide-orig', hide);
  $('origToggleBtn').textContent = hide ? '顯示原文' : '隱藏原文';
}
window.toggleOriginal = function() {
  const hide = !$('captions').classList.contains('hide-orig');
  localStorage.setItem('hide_original', hide);
  applyHideOrig(hide);
};
export function initCaptionPrefs() {
  applyCapScale(Number(localStorage.getItem('cap_scale') || 1));
  applyHideOrig(localStorage.getItem('hide_original') === 'true');
}

// ── 精準分句模式：一句講完就往上推到歷史字幕（組句在 sentence.js）──────────
export function pushSentenceCaption(orig, trans) {
  if (!$('aiSegment').checked) return;
  if (orig) setPreviousCaption('original', orig);
  setPreviousCaption('translated', trans);
  showPendingCaption({ orig: '', trans: '' });   // 這句已移到歷史，目前句清空
}

export function showPendingCaption({ orig, trans }) {
  [['originalText', orig], ['translatedText', trans]].forEach(([id, text]) => {
    $(id).textContent = text;
    $(id).classList.toggle('partial', !!text);
  });
}

function normalizeCaption(text) {
  return (text || '').replace(/\s+/g, '').trim();
}

function shouldPromotePrevious(prev, next) {
  const oldText = normalizeCaption(prev);
  const newText = normalizeCaption(next);
  if (oldText.length < 2 || !newText || oldText === newText) return false;
  if (newText.includes(oldText) || oldText.includes(newText)) return false;
  let commonPrefix = 0;
  const max = Math.min(oldText.length, newText.length);
  while (commonPrefix < max && oldText[commonPrefix] === newText[commonPrefix]) commonPrefix++;
  return commonPrefix / Math.max(oldText.length, newText.length) < 0.45;
}

// ── History slot visibility ───────────────────────────────────────────────
export function updateHistSlotVisibility() {
  for (let i = 1; i <= MAX_HIST_SIZE; i++) {
    const show = i <= S.histSize;
    ['histOrig', 'histTrans'].forEach(prefix => {
      const el = $(prefix + i);
      if (el) el.style.display = show ? '' : 'none';
    });
  }
}

// ── History queue ─────────────────────────────────────────────────────────
function renderHistQueue(type) {
  const isOrig = type === 'original';
  const q      = isOrig ? S.origHistQueue : S.transHistQueue;
  const prefix = isOrig ? 'histOrig' : 'histTrans';
  for (let i = 1; i <= MAX_HIST_SIZE; i++) {
    const el = $(prefix + i);
    if (el) el.textContent = (q[i - 1]?.text) ?? '';
  }
}

function setPreviousCaption(type, text) {
  const isOrig = type === 'original';
  const q      = isOrig ? S.origHistQueue : S.transHistQueue;

  while (q.length >= S.histSize) clearTimeout(q.pop().timer);

  const entry = { text, timer: null };
  entry.timer = setTimeout(() => {
    const idx = q.indexOf(entry);
    if (idx !== -1) { q.splice(idx, 1); renderHistQueue(type); }
  }, S.captionHoldMs);

  q.unshift(entry);
  renderHistQueue(type);
}

export function clearAllHistory() {
  S.origHistQueue.forEach(e  => clearTimeout(e.timer));
  S.transHistQueue.forEach(e => clearTimeout(e.timer));
  S.origHistQueue  = [];
  S.transHistQueue = [];
  renderHistQueue('original');
  renderHistQueue('translated');
}

export function updateImmediateCaption(type, nextText) {
  const isOrig    = type === 'original';
  const currentEl = $(isOrig ? 'originalText' : 'translatedText');
  const prevText  = isOrig ? S.lastImmediateOriginal : S.lastImmediateTranslated;

  // 這裡只決定畫面要不要換行；存逐字稿由 sentence.js 另外處理
  if (shouldPromotePrevious(prevText, nextText)) setPreviousCaption(type, prevText);
  currentEl.textContent = nextText;
  currentEl.classList.remove('partial');
  if (isOrig) S.lastImmediateOriginal   = nextText;
  else        S.lastImmediateTranslated = nextText;
}
