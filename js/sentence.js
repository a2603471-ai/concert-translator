// 組句：把 Google 一小片一小片傳來的文字接成完整句子，再存進逐字稿
//
// 為什麼需要：2026-12-23 錄下真實回傳內容，發現每則訊息只有約 1 秒的新文字（「今天」「真的很幸福。」），
// 不是整句，也不會送「這句講完了」的通知。以前把每一片當成一句，逐字稿就會支離破碎、還會漏。
// 不比對前後句像不像：片段都是新文字，重複的句子（連說兩次「我愛你們」）也要各存一次。

import { S } from './state.js?v=23';
import { SENTENCE_IDLE_MS, SENTENCE_MAX_CHARS } from './config.js?v=23';
import { cleanCaption } from './clean-text.js?v=23';
import { logTranscript } from './transcript.js?v=23';
import { pushSentenceCaption } from './captions.js?v=23';

let origBuf = '', transBuf = '', idleTimer = null;
let origDone = [];   // 已講完、還沒配到翻譯的原文

// 句尾：全形標點、!?…，或英文句點（韓文、英文用）。
// 句點前面是數字（3.5）、縮寫（Mr.、feat.）或單一字母（S.E.S.）時不算句尾
const SENTENCE_END = /^[\s\S]*?(?:[。！？!?…]|(?<!\d)(?<!\b(?:Mr|Mrs|Ms|Dr|St|vs|feat|ft|[A-Z]))\.(?=\s|$))+[」』”"')）]*/i;
const HAS_WORD = /[\p{L}\p{N}]/u;

// 從 text 前面切下已完成的句子，回傳 [完整句陣列, 剩下還沒講完的]
function cut(text) {
  const done = [];
  for (let m; (m = text.match(SENTENCE_END)); text = text.slice(m[0].length)) {
    if (HAS_WORD.test(m[0])) done.push(m[0].trim());
  }
  return [done, text];
}

export function resetSentences() {
  clearTimeout(idleTimer); idleTimer = null;
  origBuf = ''; transBuf = ''; origDone = [];
}

// 收到新片段。文字要用沒清理過的：清理會拿掉「。」，就看不出句子在哪裡結束
export function feedSentence(origText, transText) {
  if (!origText && !transText) return;

  let done;
  [done, origBuf] = cut(origBuf + (origText || ''));
  origDone.push(...done);
  [done, transBuf] = cut(transBuf + (transText || ''));
  // 一次完成好幾句時，前面各配一句原文，最後一句拿走剩下的
  done.forEach((trans, i) =>
    emit(origDone.splice(0, i < done.length - 1 ? 1 : origDone.length).join(' '), trans));

  if (transBuf.length > SENTENCE_MAX_CHARS) finishSentences();
  clearTimeout(idleTimer);
  idleTimer = setTimeout(finishSentences, SENTENCE_IDLE_MS);
}

// 停頓夠久、停止翻譯、或句子太長：沒有句尾標點也收成一句
export function finishSentences() {
  if (HAS_WORD.test(transBuf)) emit([...origDone, origBuf.trim()].filter(Boolean).join(' '), transBuf);
  resetSentences();
}

function emit(orig, trans) {
  const text = cleanCaption(trans, S.targetLang).trim();
  if (!text) return;
  logTranscript(orig, text);
  pushSentenceCaption(orig, text);
}

export const hasPending = () => HAS_WORD.test(transBuf) || origDone.length > 0 || HAS_WORD.test(origBuf);

// 還沒講完的部分，給「精準分句」模式顯示目前這句
export const pendingSentence = () => ({
  orig:  [...origDone, origBuf.trim()].filter(Boolean).join(' '),
  trans: cleanCaption(transBuf, S.targetLang),
});
