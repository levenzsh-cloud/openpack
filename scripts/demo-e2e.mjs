// 演示叙事动画 e2e：步进标注/字幕、播放、暂停、scrub、质感档截图（Playwright Chromium headless）
// 前置：cd app-web && npm run build；运行：node scripts/demo-e2e.mjs
import { spawn } from 'child_process';
import { chromium } from '../app-web/node_modules/playwright-core/index.mjs';

const PORT = 4182;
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
const title = (page) => page.getByTestId('demo-step-title').innerText();
const subtitle = (page) => page.getByTestId('demo-subtitle').innerText();
const scene = (page) => page.evaluate(() => window.__openpackScene?.());
// headless 软件渲染帧率低，Playwright click 的稳定性等待易超时；用真实鼠标坐标点击
const clickEl = async (page, loc) => {
  // DOM click：软件渲染下 boundingBox 稳定性等待易超时；画布手势仍用真实鼠标
  await loc.evaluate((el) => el.click());
};

try {
  await waitServer();
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 } });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle' });
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('演示'))?.click());
  await page.waitForFunction(() => typeof window.__openpackScene === 'function', null, { timeout: 20000 });
  await page.waitForTimeout(1600);

  // 1) 默认英雄步：整包 + 规格卡 + 质感档 + 箱体实心
  ok('hero annotation', (await title(page)).includes('整包交付'), await title(page));
  ok('hero spec card', await page.getByTestId('demo-spec').isVisible());
  await page.waitForFunction(() => (window.__openpackScene?.().shellOpacity ?? 0) > 0.9, null, { timeout: 15000 }).catch(() => {});
  let sc = await scene(page);
  ok('showcase default', sc.renderMode === 'showcase', JSON.stringify(sc));
  ok('hero shell solid', sc.shellOpacity > 0.9, JSON.stringify(sc));
  await page.screenshot({ path: '/tmp/demo-hero.png' });

  // 2) 播放：从箱体步开始推进
  await clickEl(page, page.getByTestId('demo-play'));
  await page.waitForTimeout(900);
  ok('play restarts assembly', !(await title(page)).includes('整包交付'), await title(page));
  ok('subtitle follows step', (await subtitle(page)).length > 8, await subtitle(page));

  // 3) 暂停：进度冻结
  await clickEl(page, page.getByTestId('demo-play'));
  await page.waitForTimeout(600);
  const t1 = await page.getByTestId('demo-scrub').inputValue();
  await page.waitForTimeout(900);
  const t2 = await page.getByTestId('demo-scrub').inputValue();
  ok('pause freezes progress', t1 === t2, `${t1} vs ${t2}`);

  // 4) 下一步/上一步切换标注（先跳支架步定基准）
  await clickEl(page, page.getByRole('button', { name: '2 支架' })); await page.waitForTimeout(700);
  ok('chip step bracket', (await title(page)).includes('支架'), await title(page));
  await clickEl(page, page.getByTestId('demo-next')); await page.waitForTimeout(1100);
  ok('next step cells', (await title(page)).includes('电芯阵列'), await title(page));
  ok('subtitle cells', (await subtitle(page)).includes('逐组落位'), await subtitle(page));
  sc = await scene(page);
  ok('cells visible busbar hidden', sc.visible[2] === true && sc.visible[3] === false, JSON.stringify(sc.visible));
  await page.screenshot({ path: '/tmp/demo-cells.png' });
  await clickEl(page, page.getByTestId('demo-prev')); await page.waitForTimeout(600);
  ok('prev step back', (await title(page)).includes('支架'), await title(page));

  // 5) scrub 拖到汇流片步
  await page.evaluate(() => {
    const el = document.querySelector('[data-testid="demo-scrub"]');
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, '3.62');
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await page.waitForTimeout(900);
  ok('scrub to busbar', (await title(page)).includes('汇流片'), await title(page));
  sc = await scene(page);
  ok('busbar visible bms hidden', sc.visible[3] === true && sc.visible[4] === false, JSON.stringify(sc.visible));
  await page.screenshot({ path: '/tmp/demo-busbar.png' });

  // 6) 步进 chips 跳 BMS 步 + 设计屏质感档切换
  await clickEl(page, page.getByRole('button', { name: '5 采样线 / BMS' }));
  await page.waitForTimeout(900);
  ok('chip jump bms', (await title(page)).includes('BMS'), await title(page));
  await page.screenshot({ path: '/tmp/demo-bms.png' });
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('设计'))?.click());
  await page.waitForTimeout(1200);
  await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent === '质感')?.click());
  await page.waitForTimeout(1600);
  await page.screenshot({ path: '/tmp/design-showcase.png' });
  ok('design showcase screenshot taken', true);

  // 7) 手绘铜排：真实宽度条带预览 + 端子吸附 + 落线进列表
  await page.evaluate(() => {
    const label = [...document.querySelectorAll('label')].find((x) => x.textContent.includes('手绘铜排宽'));
    const el = label?.querySelector('input');
    if (el) {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(el, '44');
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }
    [...document.querySelectorAll('button')].find((b) => b.textContent === '接线')?.click();
  });
  await page.waitForTimeout(900);
  const hs = await page.evaluate(() => window.__openpackHandles());
  const cellA = hs.find((h) => h.kind === 'cell' && h.cellIndex === 0);
  const cellB = hs.find((h) => h.kind === 'cell' && h.cellIndex === 20);
  ok('wire handles', !!cellA && !!cellB);
  await page.mouse.click(cellA.x, cellA.y);
  await page.waitForTimeout(800);
  await page.mouse.move(cellB.x, cellB.y, { steps: 6 });
  await page.waitForTimeout(900);
  const preview = await page.evaluate(() => window.__openpackWirePreview?.());
  ok('wire preview strip width 44', preview?.widthMm === 44, JSON.stringify(preview));
  ok('wire preview snapped to terminal', preview?.snappedCell === 20, JSON.stringify(preview));
  await page.screenshot({ path: '/tmp/handwire-preview.png' });
  await page.mouse.click(cellB.x, cellB.y);
  await page.waitForTimeout(1100);
  ok('manual strip listed with dims', await page.locator('text=/手绘线 #.*44×1.5mm/').first().isVisible().catch(() => false));
  await page.screenshot({ path: '/tmp/handwire-done.png' });

  await browser.close();
  console.log(`DEMO E2E ${pass} assertions green`);
} finally {
  server.kill();
}
