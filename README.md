# 演唱會即時翻譯

手機開網頁就能用的演唱會即時翻譯：用麥克風收現場語音，透過 Gemini Live API（`gemini-4-live-translate`；進階設定可切回舊版 `gemini-3.5-live-translate-preview`）即時翻譯成中文字幕。

- 線上網址：https://a2603471-ai.github.io/concert-translator/
- 純前端，Gemini API Key 由使用者自行輸入、存在瀏覽器本機（不會存進程式碼或上傳）

## 檔案結構

| 檔案 | 負責什麼 |
|---|---|
| `index.html` | 畫面元素 |
| `css/style.css` | 樣式 |
| `js/main.js` | 進入點：開始／停止翻譯 |
| `js/connection.js` | 建立 Gemini Live 連線、斷線自動接回、熱切換 |
| `js/session.js` | 收伺服器訊息、費用上限、狀態燈號、防螢幕熄滅 |
| `js/cost.js` | 費用估算：翻譯專用照時間、通用備援版逐輪累加 |
| `js/glossary-ai.js` | AI 自動產生藝人人名對照表 |
| `tools/bump_version.py` | 統一更新快取版本號 |
| `js/mic.js` | 麥克風收音與轉檔、中斷時自動恢復 |
| `js/captions.js` | 字幕顯示 |
| `js/sentence.js` | 組句：把 Google 傳來的片段接成完整句子，存進逐字稿 |
| `js/transcript.js` | 逐字稿：存進瀏覽器、保留最近 3 場、下載 |
| `js/clean-text.js` | 字幕清理：去句號、中國用語換成台灣用語 |
| `js/settings.js` | 設定畫面、藝人快速設定 |
| `js/config.js` | 固定設定：人名對照表、預設提示詞、費率、模型名稱 |
| `js/state.js` | 各檔共用的執行狀態 |
| `js/vendor/` | Google 套件 `@google/genai`（自動產生，不要手改）與授權文字 |
| `tools/genai-bundle/` | 產生 `js/vendor/` 的打包設定與鎖定版本 |

## 部署

靜態頁面，GitHub Pages 直接讀 `index.html`，`git push` 後幾分鐘內自動更新。
改了 css／js 時，推上去前執行 `python tools/bump_version.py <新數字>`（目前是 23），
一次把 `index.html` 和 js 檔裡所有 `?v=` 版本號換新，避免手機讀到「新舊混雜」的快取檔而整頁打不開。
**不要手動只改其中幾個**：同一個 js 檔的引用路徑必須一字不差，否則瀏覽器會把它載入兩次。

## Google 套件的升級方式

網站用的 `@google/genai` 放在自己的專案裡（目前 2.32.0），開網頁時不向其他網站下載程式。
升級只在需要時做，步驟都在**暫存資料夾**執行，不要在專案裡 `npm install`：

1. 把 `tools/genai-bundle/` 的三個檔複製到專案外的暫存資料夾，在那裡開終端機
2. 換版本：`npm install --ignore-scripts --save-exact @google/genai@<新版本>`（只是重新產生同一版：`npm ci --ignore-scripts`）
3. 打包：`node build.mjs <專案資料夾路徑>`，會更新 `js/vendor/google-genai.js` 和 `LICENSES.txt`
4. 有換版本的話，把暫存資料夾的 `package.json`、`package-lock.json` 複製回 `tools/genai-bundle/`，並更新本節的版本數字
5. 執行 `tools/bump_version.py` 換版本號，在本機測過「開始翻譯」和「AI 產生人名對照表」再推

## 本機測試

用了 ES module（＝瀏覽器原生的「多個 js 檔互相引用」機制），不能直接雙擊 `index.html` 開啟，要用本機伺服器：`python -m http.server 8000`，再開 http://localhost:8000
