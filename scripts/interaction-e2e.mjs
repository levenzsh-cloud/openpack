// 组件/开孔/手绘线/单颗/Ctrl并联/BMS吸附/预设往返 真实指针 e2e（Playwright Chromium headless）
// 前置：cd app-web && npm run build；运行：node scripts/interaction-e2e.mjs
import { spawn } from 'child_process';
import { chromium } from '../app-web/node_modules/playwright-core/index.mjs';

const PORT = 4181;
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], {
  cwd: new URL('../app-web', import.meta.url).pathname, stdio: 'pipe',
});
const waitServer = async () => {
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`http://localhost:${PORT}/`); if (r.ok) return; } catch { /* retry */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('preview server did not start');
};
let pass = 0;
const ok = (name, cond, extra = '') => { if (!cond) throw new Error(`${name} ${extra}`); pass++; console.log('ok', name); };
const handles = (page) => page.evaluate(() => window.__openpackHandles());
const toast = async (page) => page.locator('.toast').innerText().catch(() => '');
const drag = async (page, x, y, dx, dy) => {
  await page.mouse.move(x, y); await page.mouse.down();
  for (let i = 1; i <= 10; i++) { await page.mouse.move(x + dx * i / 10, y + dy * i / 10); await page.waitForTimeout(40); }
  const label = await page.getByTestId('drag-label').innerText().catch(() => '');
  await page.mouse.up(); await page.waitForTimeout(450);
  return label;
};

try {
  await waitServer();
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /设计/ }).first().click();
  await page.waitForFunction(() => typeof window.__openpackHandles === 'function'
    && window.__openpackHandles().some((h) => h.kind === 'cell'), null, { timeout: 20000 });
  await page.waitForTimeout(900);
  ok('brand OpenPack', (await page.locator('.brand').innerText()).includes('OpenPack'));

  // 1) 添加显示屏组件并拖动挪位（u/v 变化）
  await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.includes('显示屏')); b.scrollIntoView(); b.click(); });
  await page.waitForTimeout(450);
  let hs = await handles(page);
  const comp = hs.find((h) => h.kind === 'component');
  ok('component added', !!comp, JSON.stringify(hs.map((h) => h.kind)));
  const label1 = await drag(page, comp.x, comp.y, 90, 30);
  ok('component drag label u/v', /u -?\d+ \/ v -?\d+/.test(label1), label1);
  ok('component moved toast', (await toast(page)).includes('已挪到'), await toast(page));

  // 2) 组件一键开孔
  await page.evaluate(() => { const b = document.querySelector('[data-testid^="comp-cutout-"]'); b.scrollIntoView(); b.click(); });
  await page.waitForTimeout(450);
  ok('component cutout generated', await page.locator('text=组件轮廓').first().isVisible());
  ok('cutout toast', await page.locator('text=已开孔').first().isVisible());

  // 3) 开孔板面拖动
  hs = await handles(page);
  const cut = hs.find((h) => h.kind === 'cutout');
  ok('cutout handle', !!cut);
  const label3 = await drag(page, cut.x, cut.y, -70, 20);
  ok('cutout drag label', label3.includes('开孔 u'), label3);
  ok('cutout moved toast', (await toast(page)).includes('开孔已挪到'), await toast(page));

  // 4) 手绘连接线：A -> 空白拐点 -> B
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent === '接线')?.click());
  await page.waitForTimeout(450);
  hs = await handles(page);
  const cellA = hs.find((h) => h.kind === 'cell' && h.cellIndex === 0);
  const cellB = hs.find((h) => h.kind === 'cell' && h.cellIndex === 20);
  for (let attempt = 0; attempt < 3; attempt++) {
    hs = await handles(page);
    const a2 = hs.find((h) => h.kind === 'cell' && h.cellIndex === 0);
    const b2 = hs.find((h) => h.kind === 'cell' && h.cellIndex === 20);
    await page.mouse.click(a2.x, a2.y); await page.waitForTimeout(700);
    const mx = (a2.x + b2.x) / 2, my = Math.min(a2.y, b2.y) - 90;
    await page.mouse.move(mx, my); await page.waitForTimeout(400);
    await page.mouse.click(mx, my); await page.waitForTimeout(700);
    await page.mouse.click(b2.x, b2.y); await page.waitForTimeout(900);
    if (await page.locator('text=/手绘线 #/').first().isVisible().catch(() => false)) break;
  }
  ok('manual link created', await page.locator('text=/手绘线 #/').first().isVisible().catch(() => false)
    || (await toast(page)).includes('手绘连接'), await toast(page));
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent === '接线')?.click());
  await page.waitForTimeout(450);

  // 5) 电芯翻转极性 + 设总+（定位序号选中，避免铜排遮挡点选）
  await page.evaluate(() => {
    const el = document.querySelector('input[placeholder="输入编号回车定位"]');
    el.scrollIntoView(); el.focus();
    document.execCommand('selectAll', false, null);
    document.execCommand('insertText', false, '3');
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  await page.waitForTimeout(900);
  ok('cell panel open', await page.getByTestId('cell-flip').isVisible());
  await page.evaluate(() => document.querySelector('[data-testid="cell-flip"]').click()); await page.waitForTimeout(450);
  ok('cell flipped', await page.locator('text=已翻转极性').first().isVisible());
  await page.evaluate(() => document.querySelector('[data-testid="cell-main-pos"]').click()); await page.waitForTimeout(450);
  ok('cell main positive', await page.locator('text=总+ 落点').first().isVisible());

  // 6) 单颗红箭头拖动
  hs = await handles(page);
  const move = hs.find((h) => h.kind === 'cell-move');
  ok('cell-move handle', !!move, JSON.stringify(hs.filter((h) => h.kind.includes('cell')).map((h) => h.kind)));
  const label6 = await drag(page, move.x, move.y, 80, 24);
  ok('cell move label', label6.includes('单颗'), label6);
  ok('cell moved toast', (await toast(page)).includes('单颗'), await toast(page));

  // 7) Ctrl 多选并联（先关电芯面板避免遮挡画布）
  await page.evaluate(() => document.querySelector('.cell-card header button')?.click());
  await page.waitForTimeout(600);
  hs = await handles(page);
  const c5 = hs.find((h) => h.kind === 'cell' && h.cellIndex === 150);
  const c6 = hs.find((h) => h.kind === 'cell' && h.cellIndex === 151);
  for (const [ox, oy] of [[0, 0], [0, 18], [10, 26], [-10, 26], [0, 36]]) {
    await page.keyboard.down('ControlLeft');
    await page.mouse.move(c5.x + ox, c5.y + oy); await page.mouse.down(); await page.waitForTimeout(150); await page.mouse.up(); await page.waitForTimeout(600);
    await page.mouse.move(c6.x + ox, c6.y + oy); await page.mouse.down(); await page.waitForTimeout(150); await page.mouse.up(); await page.waitForTimeout(600);
    await page.keyboard.up('ControlLeft');
    if (await page.getByTestId('ctrl-card').isVisible().catch(() => false)) break;
  }
    ok('ctrl card', await page.getByTestId('ctrl-card').isVisible().catch(() => false), await toast(page));
  await page.evaluate(() => document.querySelector('[data-testid="ctrl-parallel"]').click()); await page.waitForTimeout(450);
  ok('ctrl parallel linked', (await toast(page)).includes('并联建连'), await toast(page));

  // 8) BMS 拖动吸附
  hs = await handles(page);
  const bms = hs.find((h) => h.kind === 'bms');
  ok('bms handle', !!bms);
  const label8 = await drag(page, bms.x, bms.y, 110, 10);
  ok('bms drag label', label8.includes('保护板'), label8);
  ok('bms snapped toast', (await toast(page)).includes('保护板已吸附'), await toast(page));

  // 9) 预设导出 -> 导入往返
  await page.evaluate(() => document.querySelector('[data-testid="preset-export"]').scrollIntoView()); await page.waitForTimeout(400);
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 10000 }),
    page.evaluate(() => document.querySelector('[data-testid="preset-export"]').click()),
  ]);
  const dlPath = '/tmp/openpack-presets-e2e.json';
  await download.saveAs(dlPath);
  ok('preset exported', download.suggestedFilename().includes('preset'));
  await page.getByTestId('preset-import').setInputFiles(dlPath);
  await page.waitForTimeout(900);
  ok('preset imported', (await toast(page)).includes('预设已导入'), await toast(page));

  await page.screenshot({ path: '/tmp/interaction-e2e.png' });
  console.log(`INTERACTION E2E OK ${pass} assertions, screenshot /tmp/interaction-e2e.png`);
  await browser.close();
} finally {
  server.kill();
}
