// Web 兜底引擎逻辑测试：多层/多包、起始角/走向、编号锁定、拓扑、测量、反推、开孔 DXF。
// 运行：node scripts/web-logic-test.mjs（用 esbuild 转译 TS 源码到临时目录，不改仓库产物）
import { execSync } from 'child_process';
import { mkdtempSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const out = mkdtempSync(join(tmpdir(), 'pack-logic-'));
const cwd = new URL('../app-web', import.meta.url).pathname;
execSync(`npx esbuild src/fallbackEngine.ts --bundle --format=esm --outfile=${out}/fallbackEngine.js`, { cwd, stdio: 'pipe' });
execSync(`npx esbuild src/types.ts --bundle --format=esm --outfile=${out}/types.js`, { cwd, stdio: 'pipe' });
execSync(`npx esbuild src/dragMath.ts --bundle --format=esm --outfile=${out}/dragMath.js`, { cwd, stdio: 'pipe' });
const fb = await import(join(out, 'fallbackEngine.js'));
const dm = await import(join(out, 'dragMath.js'));
const types = await import(join(out, 'types.js'));
const base = types.defaultInput();
let pass = 0;
const eq = (name, got, want) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) throw new Error(`${name}: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`);
  pass++; console.log('ok', name);
};
const ok = (name, cond) => { if (!cond) throw new Error(name); pass++; console.log('ok', name); };

// 多层多包：容量/颗数/高度
const multi = fb.designFallback({ ...base, layers: 2, packs: 2 }, { balanceFixed: true });
eq('multi cellCount', multi.metrics.cellCount, 16 * 13 * 4);
eq('multi capacity', multi.metrics.capacityAh, 13 * 4 * 15);
ok('multi height > single', multi.metrics.packHeightMm > fb.designFallback(base).metrics.packHeightMm + 140);
ok('separator bom', multi.bom.some((b) => b.name === '层间隔板'));
ok('pack link bom', multi.bom.some((b) => b.name === '包间并联线束'));

// 起始角镜像 + 列优先转置
const bl = fb.designFallback(base, { balanceFixed: true });
const br = fb.designFallback({ ...base, startCorner: 'back-right' }, { balanceFixed: true });
eq('mirror x', br.cells[0].xMm, -bl.cells[0].xMm);
const col = fb.designFallback({ ...base, flow: 'col-first' }, { balanceFixed: true });
eq('col-first cols', col.metrics.cols, 16);
eq('col-first rows', col.metrics.rows, 13);

// 编号锁定与撞号顺延
const numbered = fb.designFallback({ ...base, customNumbers: { 0: 99, 1: 99 } }, { balanceFixed: true });
eq('label locked', numbered.cells.find((c) => c.index === 0).label, 99);
ok('label collision shifted', numbered.cells.find((c) => c.index === 1).label !== 99);
eq('labels unique', new Set(numbered.cells.map((c) => c.label)).size, numbered.cells.length);

// 删除电芯 + 删连接片 → 拓扑 fail；手工连接去重
const broken = fb.designFallback({ ...base, excludedCells: [5], wiring: { removedSegmentIds: ['par-0-0', 'par-0-1'], manualLinks: [] } }, { balanceFixed: true });
eq('excluded count', broken.metrics.cellCount, 207);
ok('topology fail', broken.checks.find((c) => c.id === 'wir-3').status === 'fail');
const manual = fb.designFallback({ ...base, wiring: { removedSegmentIds: [], manualLinks: [{ fromCell: 0, toCell: 20 }, { fromCell: 20, toCell: 0 }] } }, { balanceFixed: true });
eq('manual dedupe', manual.busbarSegments.filter((s) => s.id.startsWith('manual-')).length, 1);

// 测量中心距：相邻并联颗距 = 节距
const dist = fb.measureDistanceMm(bl.cells, 0, 1);
ok('measure pitch', Math.abs(dist - (32 + base.cellGapMm)) < 0.6);
eq('measure missing', fb.measureDistanceMm(bl.cells, 0, 99999), null);

// 元器件/开孔进 BOM 与 DXF CUT 层
const parts = fb.designFallback({
  ...base,
  components: [{ id: 'c1', kind: 'display', label: '显示屏', widthMm: 72, heightMm: 48, depthMm: 14, face: 'front', uMm: 0, vMm: 0, priceCny: 86 }],
  cutouts: [{ id: 'k1', face: 'front', shape: 'circle', widthMm: 40, heightMm: 40, uMm: 80, vMm: 0, cornerRadiusMm: 0 }],
}, { balanceFixed: true });
ok('component bom', parts.bom.some((b) => b.name === '显示屏'));
ok('dxf cut layer', parts.exports.dxf.includes('CUT') && parts.exports.dxf.includes('BEND') && parts.exports.dxf.includes('ANNOTATION'));
const outOfBounds = fb.designFallback({ ...base, cutouts: [{ id: 'k2', face: 'front', shape: 'rect', widthMm: 60, heightMm: 30, uMm: 9999, vMm: 0, cornerRadiusMm: 0 }] }, { balanceFixed: true });
ok('cutout oob fail', outOfBounds.checks.find((c) => c.id === 'str-3').status === 'fail');

// 反推候选可应用且 S 合理
const cands = fb.reverseFallback(base);
ok('reverse candidates', cands.length === 3 && cands[0].input.series >= 15 && cands[0].input.series <= 17);

// 极柱同侧
const same = fb.designFallback({ ...base, terminalSameSide: true }, { balanceFixed: true });
ok('terminal same side', same.cells.every((c) => c.polarity === 1));

// 拖拽屏幕空间换算：32px 一步、负向、下限、方向投影、退化方向
eq('drag 32px = +1', dm.screenStepCount(32, 0, { x: 1, y: 0 }), 1);
eq('drag 100px = +3', dm.screenStepCount(100, 0, { x: 1, y: 0 }), 3);
eq('drag small = 0', dm.screenStepCount(10, 0, { x: 1, y: 0 }), 0);
eq('drag reverse = -2', dm.screenStepCount(-64, 0, { x: 1, y: 0 }), -2);
eq('drag diagonal proj', dm.screenStepCount(0, -64, { x: 0, y: -1 }), 2);
eq('drag perpendicular = 0', dm.screenStepCount(0, 90, { x: 1, y: 0 }), 0);
eq('drag degenerate dir', dm.screenStepCount(64, 0, { x: 0, y: 0 }), 2);
eq('clamp floor 1', dm.clampDelta(2, -5, 1, 40), -1);
eq('clamp ceil', dm.clampDelta(39, 5, 1, 40), 1);
eq('clamp inside', dm.clampDelta(13, 3, 1, 40), 3);
eq('face mm snap', dm.snapMm(340 + dm.screenDeltaMm(50, 0, { x: 1, y: 0 }, 0.8) * 2), 420);
eq('face mm min', dm.snapMm(10), 60);

console.log(`WEB LOGIC OK ${pass} assertions`);
