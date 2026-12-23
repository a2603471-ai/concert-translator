// 把 Google 套件（@google/genai）連同它用到的小套件打包成一個檔，放進專案的 js/vendor/。
// 網站直接用自己專案裡的這一份，不必在每次開網頁時向別的網站下載。
//
// 用法（在暫存資料夾裡執行，不要在專案裡 npm install）：
//   npm ci --ignore-scripts
//   node build.mjs <專案資料夾路徑>
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';

const repo = process.argv[2];
if (!repo || !fs.existsSync(path.join(repo, 'js', 'main.js'))) {
  console.error('用法：node build.mjs <專案資料夾路徑>');
  process.exit(1);
}
const outDir  = path.join(repo, 'js', 'vendor');
const outFile = path.join(outDir, 'google-genai.js');
fs.mkdirSync(outDir, { recursive: true });

const result = await build({
  // 專案只用到 GoogleGenAI，只匯出這一個
  stdin: { contents: "export { GoogleGenAI } from '@google/genai/web';", resolveDir: process.cwd() },
  bundle: true, format: 'esm', platform: 'browser', target: 'es2020',
  // 不壓縮空白：全部擠成一行時，金鑰掃描會把普通程式碼誤認成金鑰；傳輸量只多約 20 KB
  minifySyntax: true, minifyIdentifiers: true, charset: 'utf8', legalComments: 'none', metafile: true, write: false,
});

// 實際被包進來的套件、版本、授權
const names = new Set();
for (const file of Object.keys(result.metafile.inputs)) {
  const m = file.match(/node_modules\/((?:@[^/]+\/)?[^/]+)\//);
  if (m) names.add(m[1]);
}
const pkgs = [...names].sort().map(name => {
  const dir  = path.join('node_modules', name);
  const info = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const lic  = fs.readdirSync(dir).find(f => /^licen[sc]e/i.test(f));
  return { name, version: info.version, license: info.license, text: lic ? fs.readFileSync(path.join(dir, lic), 'utf8').trim() : '' };
});
const list = pkgs.map(p => `${p.name}@${p.version}（${p.license}）`).join('、');

const code = result.outputFiles[0].text.replace(/\s+$/, '');
fs.writeFileSync(outFile, `/* 自動產生，不要手改。內容：${list}。重新產生的方法見 README */\n${code}\n`);
fs.writeFileSync(path.join(outDir, 'LICENSES.txt'),
  pkgs.map(p => `${p.name}@${p.version}\n${p.license}\n\n${p.text}`).join('\n\n' + '='.repeat(70) + '\n\n') + '\n');
console.log(`已寫入 ${outFile}：${(fs.statSync(outFile).size / 1024).toFixed(0)} KB\n${list}`);
