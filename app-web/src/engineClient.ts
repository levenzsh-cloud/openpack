// 引擎客户端：优先动态加载 WASM 包（Rust 引擎，三端一致），
// 包缺失/加载失败/输出形状异常时降级为同契约 TS 兜底，并在 UI 明确标注当前引擎来源。
import { currentSelectionFallback, designFallback, reverseFallback } from './fallbackEngine';
import { normInput, type Candidate, type DesignInput, type DesignOutput } from './types';

export type EngineMode = 'wasm' | 'fallback';
interface WasmPkg {
  default?: (input?: unknown) => Promise<unknown>;
  design_json: (s: string) => string;
  reverse_json?: (v: number, ah: number) => string;
  current_selection_json?: (a: number, s: number) => string;
}
let pkgPromise: Promise<WasmPkg | null> | null = null;
// WASM 包由 gate 生成到 src/engine-pkg，用 import.meta.glob 静态发现：
// - 包存在：Vite/Rollup 正常打包 glue + wasm asset（dev/build 一致）；
// - 包缺失（未跑 gate 的新克隆）：glob 为空，直接走 TS 兜底，
//   不向 public 发请求、不触发 Vite dev 的 public 拦截 overlay。
// 注意不能用变量动态 import('/engine-pkg/...') 指 public：dev 会报错拦截，
// 且相对路径按页面 URL 解析仍指向 public，Rollup 也不会打包 glue/wasm。
const glueModules = import.meta.glob('./engine-pkg/engine_wasm.js');
const wasmUrls = import.meta.glob('./engine-pkg/engine_wasm_bg.wasm', {
  query: '?url', import: 'default',
});
function loadPkg(): Promise<WasmPkg | null> {
  if (!pkgPromise) {
    pkgPromise = (async () => {
      const glueLoader = Object.values(glueModules)[0] as (() => Promise<WasmPkg>) | undefined;
      const wasmLoader = Object.values(wasmUrls)[0] as (() => Promise<string>) | undefined;
      if (!glueLoader) return null;
      try {
        const mod = await glueLoader();
        if (typeof mod.design_json !== 'function') return null;
        if (mod.default) {
          const wasmUrl = wasmLoader ? await wasmLoader() : undefined;
          await mod.default(wasmUrl ? { module_or_path: wasmUrl } : undefined);
        }
        return mod;
      } catch { return null; }
    })();
  }
  return pkgPromise;
}

/** Rust 输出 → UI 形状归一化（wiringSvg→wiring.svg 等），字段缺失时用兜底补齐。 */
export function normalizeOutput(raw: any, input: DesignInput): DesignOutput | null {
  if (!raw || !raw.metrics || !Array.isArray(raw.cells) || !Array.isArray(raw.checks)) return null;
  const fb = designFallback(input, { balanceFixed: true });
  return {
    schemaVersion: 1,
    engineVersion: String(raw.engineVersion ?? 'rust'),
    ok: Boolean(raw.ok),
    cells: raw.cells.map((c: any) => ({
      index: c.index, seriesIndex: c.seriesIndex, parallelIndex: c.parallelIndex,
      xMm: c.xMm, zMm: c.zMm, yMm: c.yMm ?? 0, polarity: c.polarity > 0 ? 1 : -1,
      layerIndex: c.layerIndex ?? 0, packIndex: c.packIndex ?? 0, label: c.label ?? c.index + 1,
    })),
    metrics: { ...fb.metrics, ...raw.metrics },
    marginsMm: { ...fb.marginsMm, ...raw.marginsMm },
    busbarSegments: Array.isArray(raw.busbarSegments) ? raw.busbarSegments : fb.busbarSegments,
    balanceLeads: Array.isArray(raw.balanceLeads) && raw.balanceLeads.length ? raw.balanceLeads : fb.balanceLeads,
    checks: raw.checks,
    bom: Array.isArray(raw.bom) && raw.bom.length ? raw.bom : fb.bom,
    quote: raw.quote?.tiers?.length ? raw.quote : fb.quote,
    wiring: { svg: raw.wiring?.svg ?? raw.wiringSvg ?? fb.wiring.svg },
    exports: { ...fb.exports, ...(raw.exports ?? {}) },
  };
}

export async function design(input: DesignInput, balanceFixed: boolean): Promise<{ output: DesignOutput; mode: EngineMode }> {
  const pkg = await loadPkg();
  if (pkg) {
    try {
      const out = normalizeOutput(JSON.parse(pkg.design_json(JSON.stringify(normInput(input)))), input);
      if (out) {
        // 示例注入的线序问题由 UI 层演示，引擎本身线序正确
        if (!balanceFixed) {
          out.checks = out.checks.map((c) => c.id === 'wir-1'
            ? { ...c, status: 'fail' as const, title: '采样线序（示例注入）', detail: 'B7/B8 疑似互换：插 BMS 前万用表逐 pin 核对会发现电压跳变', fix: '一键按串号重排线序' }
            : c);
        }
        return { output: out, mode: 'wasm' };
      }
    } catch { /* fall through */ }
  }
  return { output: designFallback(input, { balanceFixed }), mode: 'fallback' };
}

export async function reverse(input: DesignInput): Promise<Candidate[]> {
  const pkg = await loadPkg();
  if (pkg?.reverse_json) {
    try {
      const raw = JSON.parse(pkg.reverse_json(input.targetVoltageV, input.targetCapacityAh)) as any[];
      if (Array.isArray(raw) && raw.length && raw[0].cell) {
        return raw.slice(0, 4).map((c, i) => {
          const inp: DesignInput = {
            ...input, cell: c.cell, series: c.series, parallel: c.parallel,
            layers: c.layers ?? 1, packs: c.packs ?? 1,
            excludedCells: [], customNumbers: {}, wiring: { removedSegmentIds: [], manualLinks: [] },
          };
          const out = designFallback(inp, { balanceFixed: true });
          return {
            id: `cand-${i}`, title: `${c.cellName} · ${c.series}S${c.parallel}P`,
            note: c.note ?? '', input: inp,
            voltageV: c.voltageV, capacityAh: c.capacityAh, energyKwh: c.energyKwh,
            costCny: out.metrics.costCny,
            fit: c.fit ?? (out.marginsMm.left >= 0 && out.marginsMm.front >= 0 ? '装得下' : '超出当前箱体，需扩箱'),
          };
        });
      }
    } catch { /* fall through */ }
  }
  return reverseFallback(input);
}

export async function currentSelection(currentA: number, series: number) {
  const pkg = await loadPkg();
  if (pkg?.current_selection_json) {
    try {
      const raw = JSON.parse(pkg.current_selection_json(currentA, series));
      if (raw && raw.connector) return {
        wireAwg: typeof raw.wireAwg === 'number' ? `${raw.wireAwg}AWG` : String(raw.wireAwg),
        connector: String(raw.connector), stripAdvice: String(raw.stripAdvice ?? ''),
      };
    } catch { /* fall through */ }
  }
  return currentSelectionFallback(currentA, series);
}
export { designFallback };
