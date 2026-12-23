// 逐字稿：每記一段就存進瀏覽器，保留最近 3 場，各自可下載
//
// 每一場各存一格（transcript_s_<開始時間>），不共用同一格，新的一場就不會蓋掉舊的。
// 新的一場要等「真的記到第一句」才會建立並清掉最舊的，所以按了開始卻沒翻到東西，不會賠掉舊逐字稿。

import { S, $, showError } from './state.js?v=19';

const KEEP       = 3;
const PREFIX     = 'transcript_s_';
const OLD_KEY    = 'transcript_autosave';   // v18 以前只有一格的存法
const OLD_MARK   = 'transcript_old_moved';  // 記錄舊資料搬過哪一份，避免每次開網頁重複搬
const REVOKE_MS  = 60000;                   // 下載網址晚一點才作廢，太早作廢 iPhone 可能還沒存完

const nowTime = () =>
  new Date().toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

const label = s => `${s.date} ${s.start}`;

// ── 讀寫 ──────────────────────────────────────────────────────────────────
function write(session) {
  try { localStorage.setItem(PREFIX + session.id, JSON.stringify(session)); return true; }
  catch (_) { return false; }   // 空間滿了，或瀏覽器不准存
}
const remove = session => localStorage.removeItem(PREFIX + session.id);

// 存在瀏覽器裡的每一場，新的在前；讀不懂的跳過、不刪
function listStored() {
  const out = [];
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(PREFIX)) continue;
      try {
        const s = JSON.parse(localStorage.getItem(key));
        if (s?.entries?.length) out.push(s);
      } catch (_) {}
    }
  } catch (_) {}
  return out.sort((a, b) => b.id - a.id);
}

// 騰出一場的位置要刪掉哪些：先刪按過下載的，再刪最舊的
function pickVictims() {
  const others = listStored().filter(s => s.id !== S.transcript?.id);
  const extra  = others.length - (KEEP - 1);
  if (extra <= 0) return [];
  return others.sort((a, b) => (b.downloaded - a.downloaded) || (a.id - b.id)).slice(0, extra);
}

// ── 記錄 ──────────────────────────────────────────────────────────────────
// 開始新的一場之前問一次；回傳 false＝使用者選擇先不要開始
export function confirmNewTranscript() {
  const cur = S.transcript;
  if (cur?.unsaved && !cur.downloaded && cur.entries.length &&
      !confirm(`剛才那場逐字稿（${cur.entries.length} 段）沒有存進手機，開始後就會消失。\n\n按「取消」：先不開始，回去下載\n按「確定」：不要了，直接開始`)) return false;

  S.transcript = null;   // 剛才那場也要算進「已經有幾場」
  const lost = pickVictims().filter(s => !s.downloaded);
  if (lost.length &&
      !confirm(`最近 ${KEEP} 場逐字稿都還沒下載，開始後會刪掉最舊的：\n${lost.map(s => `${label(s)}（${s.entries.length} 段）`).join('\n')}\n\n按「取消」：先不開始，回去下載\n按「確定」：刪掉，直接開始`)) {
    S.transcript = cur;
    return false;
  }
  return true;
}

export function beginTranscript() {
  const now = new Date();
  S.transcript = {
    id: now.getTime(),
    date: now.toLocaleDateString('zh-TW'),
    start: now.toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }),
    downloaded: false,
    entries: [],
  };
}

export function logTranscript(orig, trans) {
  const cur = S.transcript;
  cur.entries.push({ time: nowTime(), orig, trans });
  cur.downloaded = false;

  if (saveCurrent()) {
    if (cur.entries.length === 1) pickVictims().forEach(remove);
    return;
  }
  if (cur.warned) return;
  cur.warned = true;
  showError('逐字稿存不進手機（空間可能滿了）。翻譯會繼續，但停止後請馬上下載，下載前不要關掉或重新整理網頁。');
}

function saveCurrent() {
  const cur = S.transcript;
  const { unsaved, warned, ...data } = cur;
  let ok = write(data);
  if (!ok) {
    // 空間滿了：先清掉本來就要刪的，再清掉按過下載的；沒下載過的不動
    const spare = listStored().filter(s => s.id !== cur.id && s.downloaded).reverse();
    for (const s of [...pickVictims(), ...spare]) {
      remove(s);
      if ((ok = write(data))) break;
    }
  }
  cur.unsaved = !ok;
  return ok;
}

// 把 v18 以前那一格搬成新格式。原本那格保留不刪；已標「下載過」的也搬，因為以前下載失敗也會被標成下載過
export function moveOldTranscript() {
  try {
    const old = JSON.parse(localStorage.getItem(OLD_KEY) || 'null');
    if (!old?.entries?.length) return;
    const mark = `${old.date}|${old.entries[0].time}|${old.entries.length}`;
    if (localStorage.getItem(OLD_MARK) === mark) return;
    const moved = write({
      id: Date.now(), date: old.date, start: old.entries[0].time,
      downloaded: !!old.downloaded, entries: old.entries,
    });
    if (moved) localStorage.setItem(OLD_MARK, mark);
  } catch (_) {}
}

// ── 下載 ──────────────────────────────────────────────────────────────────
export function renderTranscriptList() {
  const list = listStored();
  const cur  = S.transcript;
  if (cur?.unsaved && cur.entries.length) {   // 沒存成功的那場只在記憶體裡，也要能下載
    const i = list.findIndex(s => s.id === cur.id);
    if (i >= 0) list.splice(i, 1);
    list.unshift(cur);
  }
  $('transcriptList').replaceChildren(...list.map(s => {
    const btn = document.createElement('button');
    btn.className   = 'btn btn-download' + (s.downloaded ? ' done' : '');
    btn.textContent = `⬇ 逐字稿 ${label(s)}（${s.entries.length} 段）${s.unsaved ? '・沒存進手機，請先下載' : ''}${s.downloaded ? '・已按過下載' : ''}`;
    btn.onclick     = () => download(s);
    return btn;
  }));
}

function download(session) {
  const lines = ['演唱會即時翻譯逐字稿', `日期：${label(session)}`, `共 ${session.entries.length} 段`, '', ''];
  for (const entry of session.entries) {
    lines.push(`[${entry.time}]`);
    if (entry.orig) lines.push(`原文：${entry.orig}`);
    lines.push(`翻譯：${entry.trans}`, '');
  }
  const url = URL.createObjectURL(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }));
  const a   = document.createElement('a');
  a.href     = url;
  a.download = `逐字稿_${label(session).replace(/\//g, '-').replace(/[:\s]+/g, '_')}.txt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_MS);

  // 網頁無法得知檔案有沒有真的存好，所以只記「按過下載」，按鈕留著可以再下載
  session.downloaded = true;
  if (S.transcript?.id === session.id) S.transcript.downloaded = true;
  if (!session.unsaved) write(session);
  renderTranscriptList();
}
