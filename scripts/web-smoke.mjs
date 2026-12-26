// Web 产物冒烟检查（无浏览器环境下的静态验证）：dist 资产、PWA、occt chunk、主包体积
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
const dist = new URL('../app-web/dist/', import.meta.url).pathname;
const fail = (m) => { console.error('SMOKE FAIL:', m); process.exit(1); };
const index = readFileSync(dist + 'index.html', 'utf8');
if (!index.includes('id="root"')) fail('index.html 缺 root');
const assets = readdirSync(dist + 'assets');
const main = assets.find((f) => /^index-.*\.js$/.test(f));
if (!main) fail('主包缺失');
const mainKb = Math.round(statSync(dist + 'assets/' + main).size / 1024);
if (mainKb > 1100) fail(`主包过大 ${mainKb}kB`);
const occtWasm = assets.find((f) => f.endsWith('.wasm'));
if (!occtWasm) fail('occt wasm 资产缺失');
if (!assets.some((f) => f.startsWith('occtWorker'))) fail('occt worker 缺失');
const manifest = JSON.parse(readFileSync(dist + 'manifest.webmanifest', 'utf8'));
if (manifest.display !== 'standalone') fail('manifest 非 standalone');
if (!existsSync(dist + 'sw.js')) fail('sw.js 缺失');
if (!existsSync(dist + 'engine-pkg')) fail('engine-pkg 缺失');
console.log(`SMOKE OK main=${mainKb}kB occtWasm=${Math.round(statSync(dist + 'assets/' + occtWasm).size / 1024)}kB assets=${assets.length}`);
