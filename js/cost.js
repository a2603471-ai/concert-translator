// 費用估算。兩種模型的收費方式不同：
//   翻譯專用：照聲音長度收費，用「翻譯時間 × 每分鐘費率」估算
//   通用備援版：每一輪對話都把目前整段前文重新收一次輸入費，越用越貴，要逐輪累加
//   （官方說明：ai.google.dev/gemini-api/docs/live-api/best-practices，2026-12-23 查證）

import { S } from './state.js?v=20';
import { MODELS, USD_TWD } from './config.js?v=20';

const TOK_PER_SEC     = 25;       // 聲音每秒約 25 token（輸入、輸出相同）
const OUT_BYTES_PER_TOK = 48000 / TOK_PER_SEC;   // 翻譯語音是 24kHz 16-bit，每秒 48,000 位元組
const CONTEXT_LIMIT   = 131072;   // 備援模型一段對話最多能放的 token（官方模型頁）

const model = () => MODELS[S.modelKey] || MODELS.translate;

export function resetCost() {
  S.totalInputTok  = 0;
  S.totalOutputTok = 0;
  S.currentCostTwd = 0;
  S.audioSentSecs  = 0;
  S.turnUsd        = 0;   // 已結束的各輪合計
  S.contextTok     = 0;   // 目前這段對話累積的前文
  S.turnAudioFrom  = 0;   // 這一輪從第幾秒的聲音開始算
  S.turnOutTok     = 0;
  S.turnUsageIn    = 0;   // Google 在這一輪回報的用量
  S.turnUsageOut   = 0;
}

// 這一輪目前為止的新聲音（輸入）與翻譯語音（輸出）
function pendingTok() {
  return {
    input:  (S.audioSentSecs - S.turnAudioFrom) * TOK_PER_SEC,
    output: Math.max(S.turnOutTok, S.turnUsageOut),
  };
}
const toUsd = (input, output) => (input * model().inPerM + output * model().outPerM) / 1e6;

function clearTurn() {
  S.turnAudioFrom = S.audioSentSecs;
  S.turnOutTok = S.turnUsageIn = S.turnUsageOut = 0;
}

// 一輪結束：前文＋這一輪的新聲音全部重新算一次輸入費
function settleTurn() {
  const p = pendingTok();
  if (!p.input && !p.output && !S.turnUsageIn) return;
  const input = Math.max(Math.min(S.contextTok + p.input, CONTEXT_LIMIT), S.turnUsageIn);
  S.turnUsd   += toUsd(input, p.output);
  S.contextTok = input + p.output;

  // 前文太長時 Google 會自動精簡；沒帶精簡設定時就一直累積到上限
  const c = S.extendedOff ? null : model().compression;
  if (c && S.contextTok > Number(c.triggerTokens)) S.contextTok = Number(c.slidingWindow.targetTokens);
  clearTurn();
}

// 換線時呼叫。keep=true：帶接續碼，前文還在；false：全新對話，前文歸零
export function startContext(keep) {
  const p = pendingTok();
  S.turnUsd   += toUsd(p.input, p.output);   // 這一輪還沒結束就換線：先記已經送出、收到的部分
  S.contextTok = keep ? S.contextTok + p.input + p.output : 0;
  clearTurn();
}

const sumTok = list => (list || []).reduce((n, d) => n + (d.tokenCount || 0), 0);

// 收到伺服器訊息時累加用量。每則訊息回報的是「這一次」的用量，不是總計，所以要相加
export function addUsage(message) {
  const u = message.usageMetadata;
  if (u) {
    const output = (u.responseTokenCount ?? u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount || 0);
    const input  = u.promptTokenCount ?? Math.max(0, (u.totalTokenCount || 0) - output);
    S.totalInputTok  += input;
    S.totalOutputTok += output;
    S.turnUsageIn   = Math.max(S.turnUsageIn, input, sumTok(u.promptTokensDetails));
    S.turnUsageOut += output;
  }
  const content = message.serverContent;
  for (const part of content?.modelTurn?.parts || []) {
    if (part.inlineData?.data) S.turnOutTok += part.inlineData.data.length * 0.75 / OUT_BYTES_PER_TOK;
  }
  if (content?.turnComplete || content?.interrupted) settleTurn();
}

// 目前為止的估算費用（台幣）
export function estimateTwd(secs) {
  const m = model();
  const byMinute = secs / 60 * m.perMinUsd;
  if (!m.compoundTurns) return byMinute * USD_TWD;
  const p = pendingTok();
  return Math.max(byMinute, S.turnUsd + toUsd(p.input, p.output)) * USD_TWD;
}
