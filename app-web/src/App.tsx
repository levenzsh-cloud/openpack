import { useEffect, useMemo, useState } from 'react';
import { Command, FolderOpen, HeartPulse, Moon, Save, Search, Sun, Trash2, Wrench, X, Zap } from 'lucide-react';
import { StatusIcon } from './components/ui';
import Intake from './screens/Intake';
import Design from './screens/Design';
import Quote from './screens/Quote';
import Demo from './screens/Demo';
import { useStore, type Screen } from './store';
import { saveProjects } from './share';
import type { BusbarMaterial } from './types';

const TABS: { id: Screen; label: string; hint: string }[] = [
  { id: 'intake', label: '接单', hint: '需求单+反推' }, { id: 'design', label: '设计', hint: '3D 排布校核' },
  { id: 'quote', label: '报价', hint: 'BOM+车间包' }, { id: 'demo', label: '演示', hint: '爆炸+分享确认' },
];
const CAT_LABEL: Record<string, string> = { assembly: '装配', structure: '结构', electrical: '电气', wiring: '走线', drawing: '出图' };

export default function App() {
  const s = useStore();
  const [projectsOpen, setProjectsOpen] = useState(false);
  const fails = s.output.checks.filter((c) => c.status === 'fail').length;
  const warns = s.output.checks.filter((c) => c.status === 'warn').length;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); s.set({ paletteOpen: !s.paletteOpen }); }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' && e.shiftKey) { e.preventDefault(); s.redo(); }
      else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); s.undo(); }
      if ((e.key === 'Delete' || e.key === 'Backspace') && s.screen === 'design'
        && !['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName ?? '')) {
        const ids = s.selectedCells.length ? s.selectedCells : s.selectedCell !== null ? [s.selectedCell] : [];
        if (ids.length) {
          s.updateInput({ excludedCells: [...new Set([...(s.input.excludedCells ?? []), ...ids])] });
          s.set({ selectedCells: [], selectedCell: null });
          s.toastMsg(`已删除 ${ids.length} 颗电芯（撤销可恢复）`);
        }
      }
      if (e.key === 'Escape') s.set({ paletteOpen: false, healthOpen: false, drawerOpen: false });
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  });
  return (
    <div className="app">
      <header className="topbar">
        <div className="brand"><img className="brand-logo" src={s.theme === 'dark' ? '/logo-dark.svg' : '/logo-light.svg'} alt="OpenPack 排芯" width={34} height={34} />
          <div><strong>OpenPack</strong><span>排芯 · 非标电池包接单出图</span></div></div>
        <nav className="tabs" aria-label="工作区">
          {TABS.map((t) => (
            <button key={t.id} className={s.screen === t.id ? 'on' : ''} onClick={() => s.setScreen(t.id)}>
              {t.label}<em>{t.hint}</em></button>
          ))}
        </nav>
        <div className="top-actions">
          <button className="btn ghost sm" disabled={!s.history.length} onClick={s.undo} title="撤销">撤销</button>
          <button className="btn ghost sm" disabled={!s.future.length} onClick={s.redo} title="重做">重做</button>
          <button className="btn ghost sm" onClick={() => { s.setScreen('design'); s.setView('fit'); }}>适配</button>
          <button className="btn ghost sm" onClick={() => { s.setScreen('design'); s.set({ screenshotSeq: s.screenshotSeq + 1 }); s.toastMsg('正在导出截图 PNG…'); }}>截图</button>
          <button className="btn ghost sm" onClick={() => s.toastMsg('入门引导：接单填需求 → 设计拖箭头排布 → 接线手绘 → 报价出车间包 → 演示分享确认。Ctrl+K 命令面板，Ctrl+S 保存工程。')}>入门引导</button>
          <span className={`chip ${s.engineMode === 'wasm' ? 'accent' : 'warn-chip'}`}
            title={s.engineMode === 'wasm' ? 'Rust WASM 引擎计算，三端一致' : 'WASM 引擎包未就绪，当前为同契约 TS 兜底计算（降级）'}>
            {s.engineMode === 'wasm' ? `引擎 ${s.output.engineVersion}` : 'TS 兜底引擎（降级）'}
          </span>
          <button className="btn sm" onClick={() => s.set({ healthOpen: true })}>
            <HeartPulse size={15} /> 体检{fails > 0 && <b className="bad"> {fails}✕</b>}{warns > 0 && <b className="warn"> {warns}!</b>}
          </button>
          <button className="btn ghost sm" onClick={() => setProjectsOpen(true)}><FolderOpen size={15} /> 工程库</button>
          <button className="btn ghost sm" onClick={() => s.set({ paletteOpen: true })}><Command size={14} />K</button>
          <button className="btn ghost sm" aria-label="切换深浅主题" onClick={s.toggleTheme}>
            {s.theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}</button>
        </div>
      </header>
      <main>
        {s.screen === 'intake' && <Intake />}
        {s.screen === 'design' && <Design />}
        {s.screen === 'quote' && <Quote />}
        {s.screen === 'demo' && <Demo />}
      </main>
      {s.healthOpen && <HealthModal />}
      {s.paletteOpen && <Palette close={() => s.set({ paletteOpen: false })} openProjects={() => { s.set({ paletteOpen: false }); setProjectsOpen(true); }} />}
      {projectsOpen && <ProjectsModal close={() => setProjectsOpen(false)} />}
      <footer className="status-bar">
        <span>{s.output.marginsMm.left < 0 || s.output.marginsMm.front < 0 || s.output.marginsMm.top < 0 ? '⚠ 有干涉/超箱' : '无干涉'}</span>
        <span>{s.lastSavedAt ? `已自动保存 ${s.lastSavedAt}` : '自动保存待命（改动即存本机）'}</span>
        <span>电芯 {s.output.metrics.cellCount} 颗</span>
        <span>外形 {s.output.metrics.packWidthMm}×{s.output.metrics.packDepthMm}×{s.output.metrics.packHeightMm}mm</span>
        <span>{s.output.metrics.energyKwh}kWh · {s.output.metrics.voltageV}V {s.output.metrics.capacityAh}Ah</span>
        <span>{s.ctrlCells.length ? `已选 ${s.ctrlCells.length} 颗（Ctrl 多选）` : s.selectedCell !== null ? `已选电芯 #${s.selectedCell + 1}` : '未选中'}</span>
      </footer>
      {s.toast && <div className="toast" role="status">{s.toast}</div>}
    </div>
  );
}

function HealthModal() {
  const s = useStore();
  const cats = ['assembly', 'structure', 'electrical', 'wiring', 'drawing'];
  return (
    <div className="modal-backdrop" onClick={() => s.set({ healthOpen: false })}>
      <div className="modal" role="dialog" aria-label="体检中心" onClick={(e) => e.stopPropagation()}>
        <header><h2><HeartPulse size={18} /> 体检中心</h2>
          <button className="btn ghost sm" onClick={() => s.set({ healthOpen: false })}><X size={16} /></button></header>
        <p className="muted">五类清单红黄绿；能自动修的给按钮，不能修的写清改哪个输入。</p>
        {cats.map((cat) => (
          <section key={cat} className="health-cat">
            <h3>{CAT_LABEL[cat]}</h3>
            <ul className="check-list">
              {s.output.checks.filter((c) => c.category === cat).map((c) => (
                <li key={c.id}><StatusIcon s={c.status} /><div><strong>{c.title}</strong><p>{c.detail}</p>
                  <div className="row wrap">
                    <button className="btn ghost sm" onClick={() => { s.set({ healthOpen: false, highlightCheck: c.id, view2d: false }); s.setScreen('design'); }}>定位 3D</button>
                    {c.id === 'wir-1' && !s.balanceFixed && (
                      <button className="btn sm primary" onClick={() => { s.set({ balanceFixed: true }); s.toastMsg('线序已按串号重排，pinout 电压表已更新'); }}>
                        <Wrench size={13} /> {c.fix}</button>)}
                    {c.id === 'asm-1' && !s.input.bracket.enabled && (
                      <button className="btn sm primary" onClick={() => { s.updateInput({ bracket: { ...s.input.bracket, enabled: true } }); s.toastMsg('支架已启用，BOM 同步'); }}>
                        <Wrench size={13} /> 启用支架</button>)}
                    {c.id === 'str-1' && c.status !== 'pass' && (
                      <button className="btn sm primary" onClick={() => {
                        const m = s.output.metrics;
                        s.updateInput({ enclosure: { ...s.input.enclosure, innerWidthMm: Math.ceil(m.packWidthMm + 16), innerDepthMm: Math.ceil(m.packDepthMm + 16), innerHeightMm: Math.max(s.input.enclosure.innerHeightMm, Math.ceil(m.packHeightMm + 16)) } });
                        s.toastMsg('箱体已按包体+16mm 扩容');
                      }}><Wrench size={13} /> 一键扩箱适配</button>)}
                    {c.id === 'ele-3' && c.status !== 'pass' && (
                      <button className="btn sm primary" onClick={() => { s.updateInput({ busbar: { ...s.input.busbar, material: 'copper', widthMm: Math.min(60, s.input.busbar.widthMm + 10) } }); s.toastMsg('汇流片已换紫铜并加宽 10mm'); }}>
                        <Wrench size={13} /> 换铜并加宽</button>)}
                    {c.id === 'wir-3' && c.status !== 'pass' && (
                      <button className="btn sm primary" onClick={() => { s.updateInput({ wiring: { removedSegmentIds: [], manualLinks: [] }, excludedCells: [] }); s.toastMsg('已恢复全部走线与电芯'); }}>
                        <Wrench size={13} /> 恢复全部走线</button>)}
                    {c.id === 'drw-2' && (
                      <button className="btn sm" onClick={() => { s.set({ healthOpen: false }); s.setScreen('quote'); }}>去报价屏确认</button>)}
                  </div>
                </div></li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

function Palette({ close, openProjects }: { close: () => void; openProjects: () => void }) {
  const s = useStore();
  const [q, setQ] = useState('');
  const actions = useMemo(() => {
    const mat = (m: BusbarMaterial, label: string) => ({ label: `汇流片换${label}`, run: () => { s.updateInput({ busbar: { ...s.input.busbar, material: m } }); s.toastMsg(`汇流片已换${label}，BOM 同步`); } });
    return [
      { label: '去接单屏', run: () => s.setScreen('intake') }, { label: '去设计屏（3D）', run: () => s.setScreen('design') },
      { label: '去报价屏（BOM/车间包）', run: () => s.setScreen('quote') }, { label: '去演示屏（爆炸/分享）', run: () => s.setScreen('demo') },
      { label: '打开体检中心', run: () => s.set({ healthOpen: true }) },
      { label: '直排', run: () => s.updateInput({ arrangement: 'straight' }) },
      { label: '错排', run: () => s.updateInput({ arrangement: 'staggered' }) },
      mat('copper', '紫铜'), mat('nickel', '纯镍'), mat('copper-nickel', '铜镍复合'), mat('aluminum', '铝排'),
      { label: '一键修复采样线序', run: () => s.set({ balanceFixed: true }) },
      { label: '切换 2D 俯视 / 3D', run: () => { s.setScreen('design'); s.set({ view2d: !s.view2d }); } },
      { label: '本地工程库', run: openProjects },
      { label: '保存当前方案到工程库', run: () => { s.saveProject(`${s.input.scenario} ${s.input.series}S${s.input.parallel}P`); s.toastMsg('已保存到本地工程库'); } },
      { label: '撤销上一步 (Ctrl+Z)', run: s.undo },
      { label: '定位采样线序校核', run: () => { s.setScreen('design'); s.set({ highlightCheck: 'wir-1', view2d: false }); } },
      { label: '参考件叠加显隐', run: () => { s.setScreen('design'); s.set({ refVisible: !s.refVisible }); } },
      { label: '下载 BOM.csv', run: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([s.output.exports.bomCsv], { type: 'text/csv' })); a.download = 'BOM.csv'; a.click(); } },
      { label: '下载接线示意图', run: () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([s.output.wiring.svg], { type: 'image/svg+xml' })); a.download = '接线示意图.svg'; a.click(); } },
      { label: 'AI 接口配置（接单屏）', run: () => s.setScreen('intake') },
      { label: '播放爆炸动画', run: () => { s.setScreen('demo'); s.set({ explode: 0 }); } },
      { label: '切换深浅主题', run: s.toggleTheme },
      { label: '视图：等轴', run: () => { s.setScreen('design'); s.setView('iso'); } },
      { label: '视图：顶视', run: () => { s.setScreen('design'); s.setView('top'); } },
      { label: '视图：底视（看底部）', run: () => { s.setScreen('design'); s.setView('bottom'); } },
      { label: '视图：适配', run: () => { s.setScreen('design'); s.setView('fit'); } },
      { label: '箱体显隐/拖面', run: () => { s.setScreen('design'); s.set({ showEnclosure: !s.showEnclosure }); } },
      { label: '标注开关', run: () => { s.setScreen('design'); s.set({ showLabels: !s.showLabels }); } },
      { label: '接线模式', run: () => { s.setScreen('design'); s.set({ wiringMode: !s.wiringMode, measureMode: false }); } },
      { label: '测量中心距', run: () => { s.setScreen('design'); s.set({ measureMode: true, wiringMode: false, measureCells: [] }); } },
      { label: '需求反推', run: () => { s.setScreen('design'); s.refreshCandidates(); s.set({ reverseOpen: true }); } },
      { label: '向上叠一层', run: () => { s.setScreen('design'); s.updateInput({ layers: Math.min(6, (s.input.layers ?? 1) + 1) }); } },
      { label: '并排新增包', run: () => { s.setScreen('design'); s.updateInput({ packs: Math.min(4, (s.input.packs ?? 1) + 1) }); } },
      { label: '恢复全部走线', run: () => s.updateInput({ wiring: { removedSegmentIds: [], manualLinks: [] }, excludedCells: [] }) },
      { label: '截图 PNG', run: () => { s.setScreen('design'); s.set({ screenshotSeq: s.screenshotSeq + 1 }); } },
      { label: '重做 (Ctrl+Shift+Z)', run: s.redo },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.input, s.view2d, s.refVisible, s.output]);
  const shown = actions.filter((a) => a.label.includes(q.trim()));
  return (
    <div className="modal-backdrop top" onClick={close}>
      <div className="palette" role="dialog" aria-label="命令面板" onClick={(e) => e.stopPropagation()}>
        <div className="palette-input"><Search size={16} />
          <input autoFocus placeholder="搜命令：换铜 / 错排 / 体检 / 报价…" value={q} onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && shown[0]) { shown[0].run(); close(); } }} /></div>
        <ul>{shown.map((a) => <li key={a.label}><button onClick={() => { a.run(); close(); }}>{a.label}</button></li>)}
          {!shown.length && <li className="muted pad">无匹配命令</li>}</ul>
      </div>
    </div>
  );
}

function ProjectsModal({ close }: { close: () => void }) {
  const s = useStore();
  const [name, setName] = useState(`${s.input.scenario} ${s.input.series}S${s.input.parallel}P`);
  return (
    <div className="modal-backdrop" onClick={close}>
      <div className="modal" role="dialog" aria-label="本地工程库" onClick={(e) => e.stopPropagation()}>
        <header><h2><FolderOpen size={18} /> 本地工程库</h2>
          <button className="btn ghost sm" onClick={close}><X size={16} /></button></header>
        <p className="muted">存本机浏览器（localStorage），价格与方案不上云。</p>
        <div className="row">
          <input value={name} onChange={(e) => setName(e.target.value)} aria-label="工程名" />
          <button className="btn primary" onClick={() => { s.saveProject(name || '未命名方案'); s.toastMsg('已保存到本地工程库'); }}>
            <Save size={15} /> 保存当前方案</button>
        </div>
        <ul className="project-list">
          {s.projects.map((p) => (
            <li key={p.id}><div><strong>{p.name}</strong>
              <span>{p.input.cell.name} · {new Date(p.savedAt).toLocaleString('zh-CN')}</span></div>
              <button className="btn sm" onClick={() => { s.setInput(p.input); close(); s.toastMsg('已载入工程'); }}>载入</button>
              <button className="btn ghost sm" onClick={() => {
                const list = [{ ...p, id: Date.now().toString(36), name: p.name + ' 副本', savedAt: Date.now() }, ...s.projects];
                saveProjects(list); s.set({ projects: list }); s.toastMsg('已复制工程');
              }}>复制</button>
              <button className="btn ghost sm" onClick={() => {
                const next = prompt('工程改名', p.name); if (!next?.trim()) return;
                const list = s.projects.map((x) => x.id === p.id ? { ...x, name: next.trim() } : x);
                saveProjects(list); s.set({ projects: list });
              }}>改名</button>
              <button className="btn ghost sm" aria-label="删除工程" onClick={() => s.deleteProject(p.id)}><Trash2 size={14} /></button>
            </li>
          ))}
          {!s.projects.length && <li className="muted">暂无存档，保存当前方案试试。</li>}
        </ul>
      </div>
    </div>
  );
}
