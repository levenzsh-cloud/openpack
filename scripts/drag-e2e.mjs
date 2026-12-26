// 拖箭头真实指针拖拽 e2e（Playwright Chromium headless）。
// 前置：cd app-web && npm run build && npx playwright-core install chromium
// 运行：node scripts/drag-e2e.mjs（自起 vite preview，测完关闭）
import { spawn } from 'child_process';
import { chromium } from '../app-web/node_modules/playwright-core/index.mjs';

const PORT = 4179;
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

try {
  await waitServer();
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1500, height: 950 } });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: /设计/ }).first().click();
  await page.waitForFunction(() => typeof window.__openpackHandles === 'function'
    && window.__openpackHandles().some((h) => h.kind === 'arrow' && h.axis === 'x' && h.sign === 1), null, { timeout: 20000 });
  await page.waitForTimeout(1500); // 等首帧渲染/相机稳定

  const stepperText = async () => (await page.locator('.array-stepper').first().innerText()).replace(/\s+/g, ' ');
  ok('initial parallel 13', (await stepperText()).includes('13'), await stepperText());

  const dragArrow = async (axis, sign, distPx) => {
    const h = await page.evaluate(([a, s]) => window.__openpackHandles()
      .find((x) => x.kind === 'arrow' && x.axis === a && x.sign === s), [axis, sign]);
    if (!h) throw new Error(`arrow ${axis}/${sign} not found`);
    await page.mouse.move(h.x, h.y);
    await page.mouse.down();
    const steps = 12;
    for (let i = 1; i <= steps; i++) {
      await page.mouse.move(h.x + h.dir.x * distPx * i / steps, h.y + h.dir.y * distPx * i / steps);
      await page.waitForTimeout(30);
    }
    const label = await page.getByTestId('drag-label').innerText().catch(() => '');
    await page.mouse.up();
    await page.waitForTimeout(600);
    return label;
  };

  // 向外拖 100px ≈ +3 列，拖动中标注实时出现
  const label1 = await dragArrow('x', 1, 100);
  ok('drag label shows +3', label1.includes('+3'), label1);
  ok('parallel 13 -> 16', (await stepperText()).includes('16'), await stepperText());

  // 反向拖 64px ≈ -2 列
  const label2 = await dragArrow('x', -1, -64); // 左箭头向内拖 = 减少（右箭头此时可能压在右栏下）
  ok('drag label shows -2', label2.includes('−2'), label2);
  ok('parallel 16 -> 14', (await stepperText()).includes('14'), await stepperText());

  // 红箭头叠层 +32px ≈ +1 层
  await dragArrow('y', 1, 40);
  const layers = (await page.locator('.array-stepper').nth(2).innerText()).replace(/\s+/g, ' ');
  ok('layers 1 -> 2', layers.includes('2'), layers);

  // 步进兜底 + 一次撤销回退
  await page.getByTestId('array-step-x-plus').click();
  await page.waitForTimeout(400);
  ok('stepper plus 14 -> 15', (await stepperText()).includes('15'), await stepperText());
  await page.getByRole('button', { name: '撤销', exact: true }).click();
  await page.waitForTimeout(400);
  ok('undo once 15 -> 14', (await stepperText()).includes('14'), await stepperText());

  await page.screenshot({ path: '/tmp/drag-e2e.png' });
  await browser.close();
  console.log(`DRAG E2E OK ${pass} assertions`);
} finally {
  server.kill('SIGTERM');
}
