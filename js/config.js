// 固定設定：藝人人名對照表、預設提示詞、費率、時間參數

export const MAMAMOO_GLOSSARY =
`本場演唱會藝人名稱對照（翻譯時優先使用此表，不得自行改動）：

MAMAMOO 藝名：
- Solar / 솔라 → 頌樂
- Moon Byul / 문별 → 玟星
- Whee In / 휘인 → 輝人
- Hwa Sa / 화사 → 華莎

MAMAMOO 本名：
- 김용선 / Kim Yong-sun → 金容仙
- 문별이 / Moon Byul-yi → 文星伊
- 정휘인 / Jung Whee-in → 丁輝人
- 안혜진 / Ahn Hye-jin → 安惠真

MAMAMOO 粉絲名：
- 무무 / MooMoo → MooMoo（不要翻成「木木」）

MAMAMOO 歌名：
- 미스터 애매모호 / Mr.애매모호（可能聽成「미스터의 메모」）→ Mr. Ambiguous`;

export const SUPERJUNIOR_GLOSSARY =
`本場演唱會藝人名稱對照（翻譯時優先使用此表，不得自行改動）：

Super Junior 藝名／本名：
- Leeteuk / 이특 → 利特
- Heechul / 희철 → 希澈
- Yesung / 예성 → 藝聲
- Shindong / 신동 → 神童
- Eunhyuk / 은혁 → 銀赫
- Donghae / 동해 → 東海
- Siwon / 시원 → 始源
- Ryeowook / 려욱 → 厲旭
- Kyuhyun / 규현 → 圭賢`;

export const DEFAULT_SYS_PROMPT =
`你是演唱會現場即時口譯員，負責將藝人說的話翻譯成台灣繁體中文。

<artist_glossary>
${MAMAMOO_GLOSSARY}
</artist_glossary>

<rules>
1. 只輸出翻譯結果，不加任何說明或開場白。
2. 口語化：使用台灣自然口語，簡短直白，避免書面語腔調。
3. 禁用中國用語（網絡→網路、視頻→影片、軟件→軟體、數據→資料）。
4. 專有名詞：歌名保留韓文原文；藝人名優先查 artist_glossary，有對照就用中文譯名；查無對照時保留英文羅馬拼音，禁止自行以漢字音譯。
5. 不加全角句號「。」，保持字幕輕盈感；感嘆號「！」、問號「？」正常使用。
6. 演唱會用語自然轉換：안코르→安可、화이팅→加油、오빠/언니視情況保留或翻譯。
7. 忠實保留情緒：感嘆、呼喊、粗口直翻，不美化不刪減。
8. 語句不完整時照樣翻，不補全、不猜測說話者意圖。
9. 多人同時說話時，翻譯能辨識出的內容，其餘略過；不需標示說話者身份。
</rules>`;

// 翻譯模型（費率來源：ai.google.dev/gemini-api/docs/pricing，2026-11-19 查證；USD／每百萬 token）
// translate：翻譯專用新版（Gemini 4，2026-12-03 換上）；translate35：上一代翻譯專用（預覽版），新版連不上時手動切回
// live：通用正式版，翻譯專用都不能用時的備援，靠提示詞翻譯
// （2026-12-03 查價目頁：4 Live Translate 與 3.5 費率相同）
export const MODELS = {
  translate:   { id: 'gemini-4-live-translate',           inPerM: 3.50, outPerM: 21.00, perMinUsd: 0.0368 },
  translate35: { id: 'gemini-3.5-live-translate-preview', inPerM: 3.50, outPerM: 21.00, perMinUsd: 0.0368 },
  // compoundTurns：每一輪都會把前文重新計費（見 cost.js）；compression 限制前文長度，讓費用不會無限變貴
  live:        { id: 'gemini-3.8-live',                  inPerM: 3.00, outPerM: 12.00, perMinUsd: 0.023,
                 compoundTurns: true,
                 compression: { triggerTokens: '25000', slidingWindow: { targetTokens: '8000' } } },
};
// AI 產生人名對照表用的文字模型：依序嘗試，前面的忙碌或下架就換下一個
// （2026-11-19 官方模型頁皆為正式版）
export const GLOSSARY_MODELS = ['gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'];
// 各模型的「思考程度」：列人名表不需要深思，想太久會超過 30 秒逾時
// （2026-11-26 實測：3.8-flash、3.6-flash 用預設都等滿 30 秒沒回應，預設最低的 lite 7 秒完成）
// ⚠️ 3.8-flash 不支援 MINIMAL（官方 thinking 文件），設了會報錯而且不會換備援，只能用 LOW
export const GLOSSARY_THINKING = {
  'gemini-3.8-flash':      'LOW',
  'gemini-3.6-flash':      'MINIMAL',
  'gemini-3.5-flash-lite': 'MINIMAL',
};
export const USD_TWD        = 32;
export const SENTENCE_IDLE_MS   = 2500;   // 沒有句尾標點時，停頓這麼久就當成講完（片段約 1 秒來一次）
export const SENTENCE_MAX_CHARS = 120;    // 一直沒有標點（例如唱歌）時，超過這麼長先收成一句
export const CAPTION_HISTORY_VERSION = '4';
export const MAX_HIST_SIZE = 5;

export const LANG_NAMES = { 'zh-Hant': '台灣繁體中文', en: '英文', ja: '日文' };

// 備援模型沒有翻譯專用設定，要在提示詞最前面講清楚「只翻譯、不對話」
export const BACKUP_MODEL_PREFIX = target =>
`你現在是同步口譯機，不是聊天助理：
- 把聽到的每一句話直接翻譯成${LANG_NAMES[target] || target}並說出來
- 只說翻譯內容，絕對不要回答問題、不要跟說話的人對話、不要加評論
- 聽到音樂、歡呼或聽不清楚時保持安靜

`;

// 來源語言：Google 不接受「指定聽寫語言」（2026-12-05 實測選韓文直接連不上；
// 官方文件聽寫設定只能給空白、語言由模型自動判斷），所以改成提示詞第一句提醒
const SOURCE_NAMES = { ja: '日文', ko: '韓文', en: '英文', 'zh-Hans': '簡體中文' };
export const SOURCE_LANG_HINT = source =>
  SOURCE_NAMES[source] ? `講者主要說${SOURCE_NAMES[source]}。\n\n` : '';
