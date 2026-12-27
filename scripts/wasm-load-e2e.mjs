// WASM 加载回归 e2e：dev 无 Vite overlay + 引擎=wasm；移走 src/engine-pkg 后 dev 仍可开且标注 TS 兜底
// 运行：node scripts/wasm-load-e2e.mjs（需 app-web/node_modules 与 src/engine-pkg 已生成）
import { spawn } from 'child_process';
import { existsSync, renameSync } from 'fs';
import { chromium } from '../app-web/node_modules/playwright-core/index.mjs';

const appWeb = new URL('../app-web', import.meta.url).pathname;
const pkgDir = appWeb + '/src/engine-pkg';
const bakDir = appWeb + '/src/engine-pkg.bak-e2e';
let pass = 0;
const ok = (name, cond, extra = '') => { if (!cond) throw new Error(`${name} ${extra}`); pass++; console.log('ok', name); };

async function runDev(port, shot) {
  const server = spawn('npx', ['vite', '--port', String(port), '--strictPort'], { cwd: appWeb, stdio: 'pipe' });
  let log = '';
  server.stdout.on('data', (d) => { log += d; });
  server.stderr.on('data', (d) => { log += d; });
  try {
    for (let i = 0; i < 60; i++) {
      try { const r = await fetch(`http://localhost:${port}/`); if (r.ok) break; } catch { /* retry */ }
      await new Promise((r) => setTimeout(r, 500));
    }
    const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
    const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (msg) => { if (msg.type() === 'error') errors.push(msg.text()); });
    await page.goto(`http://localhost:${port}/`, { waitUntil: 'domcontentloaded' });
    // 等引擎模式落定（wasm 或兜底 chip 出现）
    await page.waitForFunction(() => /引擎|兜底/.test(document.querySelector('.topbar')?.textContent ?? ''),
      null, { timeout: 30000 });
    await page.waitForTimeout(2500);
    const topbar = await page.locator('.topbar').innerText();
    const overlay = await page.evaluate(() => !!document.querySelector('vite-error-overlay'));
    if (shot) await page.screenshot({ path: shot });
    await browser.close();
    return { topbar, overlay, errors, log };
  } finally {
    server.kill();
    await new Promise((r) => setTimeout(r, 600));
  }
}

try {
  ok('engine-pkg exists (gate generated)', existsSync(pkgDir + '/engine_wasm.js'));
  const a = await runDev(4191, '/tmp/dev-wasm.png');
  ok('dev no vite overlay (wasm present)', !a.overlay, a.errors.join(' | '));
  ok('dev engine mode wasm', /引擎 \d/.test(a.topbar) && !a.topbar.includes('兜底'), a.topbar.replace(/\n/g, ' '));
  ok('dev no public engine-pkg error', !/public.*engine-pkg|Failed to load url \/engine-pkg/.test(a.errors.join(' ') + a.log),
    a.errors.join(' | '));

  renameSync(pkgDir, bakDir);
  try {
    const b = await runDev(4192, '/tmp/dev-fallback.png');
    ok('dev no vite overlay (pkg missing)', !b.overlay, b.errors.join(' | '));
    ok('dev fallback labelled', b.topbar.includes('TS 兜底引擎'), b.topbar.replace(/\n/g, ' '));
  } finally {
    renameSync(bakDir, pkgDir);
  }
  ok('engine-pkg restored', existsSync(pkgDir + '/engine_wasm.js'));
  console.log(`WASM LOAD E2E ${pass} assertions green`);
} catch (e) {
  if (existsSync(bakDir) && !existsSync(pkgDir)) renameSync(bakDir, pkgDir);
  throw e;
}
