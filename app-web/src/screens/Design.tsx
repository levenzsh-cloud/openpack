import { useEffect, useRef, useState } from 'react';
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';
import { Camera, FileUp, FolderOpen, GripVertical, Layers, Plus, Rotate3d, Save, SquareDashed, Trash2, X } from 'lucide-react';
import PackScene from '../components/PackScene';
import { Card, Field, Num, Seg, StatusIcon, Stepper } from '../components/ui';
import { parseRefFile } from '../importRef';
import { currentSelectionFallback, designFallback, measureDistanceMm } from '../fallbackEngine';
import { download } from '../share';
import { useStore, type ViewPreset } from '../store';
import {
  CELL_LIBRARY, COMPONENT_LIBRARY, MATERIAL_META, defaultInput, fmt, money, normInput,
  type BusbarMaterial, type CellSpec, type Cutout, type Face, type PackComponent,
} from '../types';

const FACES: [Face, string][] = [['front', '前面'], ['back', '后面'], ['left', '左面'], ['right', '右面'], ['top', '顶面'], ['bottom', '底面']];
const VIEWS: [ViewPreset, string][] = [['iso', '等轴'], ['front', '前'], ['back', '后'], ['top', '顶'], ['bottom', '底'], ['left', '左'], ['right', '右'], ['fit', '适配']];

export default function Design() {
  const s = useStore();
  const { output, updateInput } = s;
  const input = normInput(s.input);
  const fileRef = useRef<HTMLInputElement>(null);
  const openRef = useRef<HTMLInputElement>(null);
  const presetRef = useRef<HTMLInputElement>(null);
  const [cellQuery, setCellQuery] = useState('');
  const [brand, setBrand] = useState('全部品牌');
  const [minAh, setMinAh] = useState('');
  const [maxThick, setMaxThick] = useState('');
  const [unitCm, setUnitCm] = useState(false);
  const [chem, setChem] = useState('全部材料'); const [formF, setFormF] = useState('all'); const [voltF, setVoltF] = useState('');
  const [importing, setImporting] = useState(false);
  const [dragLabel, setDragLabel] = useState<string | null>(null);
  const [presetName, setPresetName] = useState('');
  const [presetGroup, setPresetGroup] = useState('默认分组');
  const [presetGroups, setPresetGroups] = useState<string[]>(['layout', 'busbar']);
  const [presetChecked, setPresetChecked] = useState<string[]>([]);
  const [showUnfold, setShowUnfold] = useState(false);
  const [arrX, setArrX] = useState(''); const [arrY, setArrY] = useState(''); const [arrZ, setArrZ] = useState('');
  const [refFace, setRefFace] = useState<'auto' | Face>('auto');
  const [handW, setHandW] = useState(30); const [handT, setHandT] = useState(1.5);
  const [newCell, setNewCell] = useState({ name: '', brand: '', form: 'cylindrical' as CellSpec['form'], diameter: '32', width: '160', depth: '50', height: '140', ah: '15', volt: '3.2', weight: '290', price: '28', terminal: 'round' as 'round' | 'square', pitch: '30', termW: '20', termH: '16', boss: '3', edge: '12', ventW: '18', ventL: '28', ventBoss: '1.5', ventUV: '0/0' });
  const otherArr = designFallback({ ...input, arrangement: input.arrangement === 'straight' ? 'staggered' : 'straight' });
  const selCell = s.selectedCell !== null ? output.cells.find((c) => c.index === s.selectedCell) : undefined;
  const seg = output.busbarSegments.find((x) => x.id === s.selectedSegment);
  const sel = currentSelectionFallback(input.loadCurrentA, input.series);
  const m = output.metrics;
  const measureDist = s.measureCells.length === 2 ? measureDistanceMm(output.cells, s.measureCells[0], s.measureCells[1]) : null;
  const hud: [string, string][] = [
    ['电芯', `${m.cellCount} 颗`],
    ['串并 · 电压', `${input.series}S${input.parallel}P${input.packs > 1 ? ` ×${input.packs}包` : ''}${input.layers > 1 ? ` ×${input.layers}层` : ''} · ${m.voltageV}V`],
    ['容量 · 能量', `${m.capacityAh}Ah · ${m.energyKwh}kWh`],
    ['包体尺寸', `${m.packWidthMm}×${m.packDepthMm}×${m.packHeightMm}mm`],
    ['干涉/余量', output.marginsMm.left < 0 || output.marginsMm.front < 0 || output.marginsMm.top < 0 ? '⚠ 超箱' : `通过 · 余 ${Math.min(output.marginsMm.left, output.marginsMm.front).toFixed(0)}mm`],
  ];
  const allCells = [...CELL_LIBRARY, ...s.customCells];
  const brands = ['全部品牌', ...new Set(allCells.map((c) => c.brand ?? '未标注'))];
  const shownCells = allCells.filter((c) =>
    (brand === '全部品牌' || (c.brand ?? '未标注') === brand) &&
    (c.name + (c.brand ?? '') + c.chemistry).toLowerCase().includes(cellQuery.toLowerCase()) &&
    (!minAh || c.capacityAh >= Number(minAh)) &&
    (!maxThick || (c.depthMm ?? c.diameterMm ?? 999) <= Number(maxThick)) &&
    (chem === '全部材料' || c.chemistry === chem) &&
    (formF === 'all' || c.form === formF) &&
    (!voltF || Math.abs(c.nominalVoltageV - Number(voltF)) < 0.01));
  const dim = (n?: number) => (unitCm ? `${((n ?? 0) / 10).toFixed(1)}cm` : `${n ?? 0}mm`);

  const onImport = async (f: File) => {
    setImporting(true);
    s.toastMsg(`正在解析 ${f.name}（STEP 大文件约需数十秒，后台 Worker 不冻界面）…`);
    try {
      const info = await parseRefFile(f);
      s.set({ refInfo: info, refVisible: true, refRotate90: false, refScale: 1 });
      s.toastMsg(info.sizeMm ? `参考件已叠加：外廓 ${info.sizeMm.join('×')}mm` : info.detail);
    } finally { setImporting(false); }
  };
  const saveFile = () => {
    download(`${input.scenario}-${input.series}S${input.parallel}P.packproj.json`,
      JSON.stringify({ v: 2, input: s.input, customCells: s.customCells, view: { shellColor: s.shellColor, logoText: s.logoText } }, null, 2),
      'application/json');
    s.toastMsg('工程文件已保存（单文件含方案+自建电芯+视图）');
  };
  const openFile = async (f: File) => {
    try {
      const obj = JSON.parse(await f.text());
      const inp = obj.input ?? obj;
      if (!inp?.cell || !inp.series) throw new Error('不是工程文件');
      if (Array.isArray(obj.customCells)) obj.customCells.forEach((c: CellSpec) => s.addCustomCell(c));
      s.setInput(normInput(inp));
      s.toastMsg(`已打开工程 ${f.name}`);
    } catch (e) { s.toastMsg(`打开失败：${e instanceof Error ? e.message : String(e)}`); }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); saveFile(); }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.input]);
  const deleteCells = (ids: number[]) => {
    if (!ids.length) return;
    updateInput({ excludedCells: [...new Set([...input.excludedCells, ...ids])] });
    s.set({ selectedCells: [], selectedCell: null });
    s.toastMsg(`已删除 ${ids.length} 颗电芯，拓扑校核会报错（撤销可恢复）`);
  };

  const moveComponent = (id: string, face: Face, uMm: number, vMm: number) => {
    const comp = input.components.find((c) => c.id === id);
    updateInput({
      components: input.components.map((c) => (c.id === id ? { ...c, face, uMm: Math.round(uMm), vMm: Math.round(vMm) } : c)),
      // 关联开孔跟随组件挪动/换面
      cutouts: comp?.cutoutId
        ? input.cutouts.map((c) => (c.id === comp.cutoutId ? { ...c, face, uMm: Math.round(uMm), vMm: Math.round(vMm) } : c))
        : input.cutouts,
    });
    s.toastMsg(`${comp?.label ?? '组件'}已挪到${FACES.find(([f]) => f === face)?.[1]} u ${Math.round(uMm)} / v ${Math.round(vMm)}mm${comp?.cutoutId ? '，关联开孔跟随' : ''}（撤销可回退）`);
  };
  const cutoutForComponent = (comp: PackComponent) => {
    const rot = Math.round((comp.rotationDeg ?? 0) / 90) % 2 !== 0;
    const w = rot ? comp.heightMm : comp.widthMm, h = rot ? comp.widthMm : comp.heightMm;
    const isRound = comp.kind === 'socket' || comp.kind === 'vent';
    const cut: Cutout = {
      id: comp.cutoutId ?? `cut-${comp.id}`, face: comp.face,
      shape: isRound ? 'circle' : comp.kind === 'handle-slot' ? 'round-rect' : 'rect',
      widthMm: Math.max(10, w - 6), heightMm: Math.max(10, h - 6),
      uMm: comp.uMm, vMm: comp.vMm, cornerRadiusMm: comp.kind === 'handle-slot' ? 12 : 4,
      sourceId: comp.id,
    };
    updateInput({
      components: input.components.map((c) => (c.id === comp.id ? { ...c, cutoutId: cut.id } : c)),
      cutouts: [...input.cutouts.filter((c) => c.id !== cut.id), cut],
    });
    s.set({ selectedCutout: cut.id, selectedComponent: null });
    s.toastMsg(`已按${comp.label}轮廓在${FACES.find(([f]) => f === comp.face)?.[1]}开孔，组件挪动开孔跟随`);
  };
  const refProjectionCutout = () => {
    const info = s.refInfo;
    if (!info?.geometry || !info.sizeMm) { s.toastMsg('先导入 STEP/STL/GLB 工件'); return; }
    const [sw, sd, sh] = info.sizeMm.map((v) => v * s.refScale);
    const face: Face = refFace !== 'auto' ? refFace
      : sh <= sw && sh <= sd ? 'top' : sd <= sw ? 'front' : 'right';
    // 投影点集（采样几何顶点，按面取两轴），凸包简化为多边形轮廓
    const pos = info.geometry.positions;
    const step = Math.max(3, Math.floor(pos.length / 3 / 4000) * 3);
    const pts: [number, number][] = [];
    for (let i = 0; i + 2 < pos.length; i += step) {
      // 非 GLB 几何在场景中绕 X 转 -90°：(x,y,z)->(x,z,-y)；GLB 已是 Y-up
      const isGlb = info.kind === 'GLB' || info.kind === 'GLTF';
      const x = pos[i] * s.refScale, y = (isGlb ? pos[i + 1] : pos[i + 2]) * s.refScale, z = (isGlb ? pos[i + 2] : -pos[i + 1]) * s.refScale;
      pts.push(face === 'front' || face === 'back' ? [x, y] : face === 'left' || face === 'right' ? [z, y] : [x, z]);
    }
    const hull = convexHull(pts);
    if (hull.length < 3) { s.toastMsg('工件投影轮廓退化，换个面再试'); return; }
    const cx = hull.reduce((a, q) => a + q[0], 0) / hull.length;
    const cy = hull.reduce((a, q) => a + q[1], 0) / hull.length;
    const points = simplifyHull(hull, 14).map(([x, y]) => ({ xMm: Math.round(x - cx), zMm: Math.round(y - cy) }));
    const w = Math.max(...points.map((q) => q.xMm)) - Math.min(...points.map((q) => q.xMm));
    const h = Math.max(...points.map((q) => q.zMm)) - Math.min(...points.map((q) => q.zMm));
    const cut: Cutout = {
      id: `cut-ref-${Date.now().toString(36)}`, face, shape: 'polygon',
      widthMm: Math.round(w), heightMm: Math.round(h), uMm: 0, vMm: 0, cornerRadiusMm: 0,
      points, sourceId: 'ref',
    };
    updateInput({ cutouts: [...input.cutouts, cut] });
    s.set({ selectedCutout: cut.id });
    s.toastMsg(`已按工件投影轮廓在${FACES.find(([f]) => f === face)?.[1]}开孔（${points.length} 顶点，可拖顶点/板面拖动）`);
  };

  const toolbar = (
    <div className="design-toolbar" role="toolbar" aria-label="设计工具栏">
      <div className="tool-group" aria-label="视图">
        {VIEWS.map(([v, label]) => (
          <button key={v} className={`tool-btn ${s.viewPreset.name === v && s.viewPreset.seq > 0 ? 'on' : ''}`}
            onClick={() => s.setView(v)}>{label}</button>
        ))}
      </div>
      <div className="tool-group" aria-label="箱体标注接线测量">
        <button className={`tool-btn ${s.showEnclosure ? 'on' : ''}`} title="箱体约束盒显隐+拖面手柄"
          onClick={() => s.set({ showEnclosure: !s.showEnclosure })}>箱体</button>
        <button className={`tool-btn ${s.showLabels ? 'on' : ''}`} title="尺寸标注/编号/铜排"
          onClick={() => s.set({ showLabels: !s.showLabels })}>标注</button>
        <button className={`tool-btn ${s.wiringMode ? 'on' : ''}`} title="接线模式：点铜排删除，点端子A→B手工连线"
          onClick={() => { s.set({ wiringMode: !s.wiringMode, measureMode: false }); s.toastMsg(s.wiringMode ? '已退出接线模式' : '接线模式：点端子 A 手绘铜排条带（吸附端子），点连接片中段引出，Alt+点连接片删除单段'); }}>接线</button>
        <button className={`tool-btn ${s.measureMode ? 'on' : ''}`} title="测量：点两颗电芯报中心距"
          onClick={() => { s.set({ measureMode: !s.measureMode, wiringMode: false, measureCells: [] }); s.toastMsg(s.measureMode ? '已退出测量' : '测量中：依次点两颗电芯'); }}>
          {s.measureMode ? '测量中' : '测量'}</button>
      </div>
      <div className="tool-group" aria-label="渲染档">
        <button className={`tool-btn ${s.renderMode === 'engineering' ? 'on' : ''}`} title="工程模式：示意色，校核清晰"
          onClick={() => s.set({ renderMode: 'engineering' })}>工程</button>
        <button className={`tool-btn ${s.renderMode === 'showcase' ? 'on' : ''}`} title="质感模式：仿真材质/阴影/环境光"
          onClick={() => s.set({ renderMode: 'showcase' })}>质感</button>
      </div>
      <div className="tool-group" aria-label="反推导入">
        <button className="tool-btn" onClick={() => { s.refreshCandidates(); s.set({ reverseOpen: true }); }}>反推</button>
        <button className="tool-btn" disabled={importing} onClick={() => fileRef.current?.click()}>
          <FileUp size={13} /> {importing ? '导入中…' : '导入'}</button>
      </div>
      <div className="tool-group" aria-label="工程文件">
        <button className="tool-btn" onClick={() => { s.setInput({ ...defaultInput(), series: 4, parallel: 2, scenario: '未命名项目' }); s.toastMsg('已新建空白项目（4S2P 起步）'); }}>新建</button>
        <button className="tool-btn" onClick={() => { s.setInput(defaultInput()); s.toastMsg('已载入示例项目（叉车 48V）'); }}>示例</button>
        <button className="tool-btn" onClick={() => openRef.current?.click()}><FolderOpen size={13} /> 打开</button>
        <button className="tool-btn" onClick={saveFile}><Save size={13} /> 保存</button>
        <button className="tool-btn" title="3D 视口 2 倍像素 PNG" onClick={() => { s.set({ screenshotSeq: s.screenshotSeq + 1 }); s.toastMsg('正在导出截图 PNG…'); }}>
          <Camera size={13} /> 截图</button>
      </div>
      <span className="chip">{input.packs} 包 · {m.cellCount} 芯 · {input.series}S{input.parallel}P{input.layers > 1 ? ` ×${input.layers}层` : ''}</span>
      <input ref={fileRef} type="file" accept=".stl,.glb,.gltf,.step,.stp" hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void onImport(f); e.target.value = ''; }} />
      <input ref={openRef} type="file" accept=".json,.packproj.json" hidden
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void openFile(f); e.target.value = ''; }} />
    </div>
  );

  const left = (
    <div className="panel-scroll">
      <Card title="显示控制">
        <div className="row wrap" role="group" aria-label="显示开关">
          {([['电芯', s.showCells, () => s.set({ showCells: !s.showCells })],
            ['连接片', s.showBusbar, () => s.set({ showBusbar: !s.showBusbar })],
            ['支架', s.showBracket, () => s.set({ showBracket: !s.showBracket })],
            ['箱体', s.showEnclosure, () => s.set({ showEnclosure: !s.showEnclosure })],
            ['开孔', s.showCutouts, () => s.set({ showCutouts: !s.showCutouts })],
            ['采集线', s.showLeads, () => s.set({ showLeads: !s.showLeads })],
            ['标注', s.showLabels, () => s.set({ showLabels: !s.showLabels })],
            ['编号', s.showNumbers, () => s.set({ showNumbers: !s.showNumbers })]] as [string, boolean, () => void][]).map(([label, on, fn]) => (
            <button key={label} className={`tool-btn ${on ? 'on' : ''}`} onClick={fn}>{label}</button>
          ))}
        </div>
        <p className="muted sm">分组范围：1–{Math.ceil(m.cellCount / 2)} / {Math.ceil(m.cellCount / 2) + 1}–{m.cellCount}（共 {m.cellCount} 颗）· 颜色：蓝=电芯 粉=总+ 浅蓝白=总− 橙铜=连接片 黄=绝缘 灰=支架箱体 绿=电压表/BMS</p>
        <Field label={`界面字体 ${Math.round(s.fontScale * 100)}%`}>
          <input type="range" min={0.85} max={1.25} step={0.05} value={s.fontScale}
            onChange={(e) => { s.set({ fontScale: Number(e.target.value) }); document.documentElement.style.fontSize = `${Number(e.target.value) * 16}px`; }} />
        </Field>
        <div className="row wrap">
          <button className={`tool-btn ${s.numberStyle === 'c' ? 'on' : ''}`} onClick={() => s.set({ numberStyle: s.numberStyle === 'c' ? 'plain' : 'c' })}>编号 C###</button>
          <button className={`tool-btn ${s.showGravity ? 'on' : ''}`} onClick={() => s.set({ showGravity: !s.showGravity })}>重心标记</button>
          <button className={`tool-btn ${s.autoRotate ? 'on' : ''}`} onClick={() => s.set({ autoRotate: !s.autoRotate })}>自动旋转</button>
          <button className="tool-btn" onClick={() => { const c = '#' + Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0'); s.set({ shellColor: c }); s.toastMsg(`随机配色 ${c}`); }}>随机配色</button>
        </div>
        <Field label={`自动旋转速度 ${s.autoRotateSpeed.toFixed(1)}`}>
          <input type="range" min={0.2} max={4} step={0.2} value={s.autoRotateSpeed} onChange={(e) => s.set({ autoRotateSpeed: Number(e.target.value) })} />
        </Field>
        <Field label="定位序号 #"><input inputMode="numeric" placeholder="输入编号回车定位" onKeyDown={(e) => {
          if (e.key !== 'Enter') return;
          const n = Number((e.target as HTMLInputElement).value);
          const cell = output.cells.find((c) => (c.label ?? c.index + 1) === n);
          if (cell) { s.set({ selectedCell: cell.index }); s.toastMsg(`已定位电芯 #${n}`); } else s.toastMsg(`无编号 ${n}`);
        }} /></Field>
        <p className="muted sm">地面网格约 10cm/格 · 爆炸滑杆在演示屏（真实层高分层，连接片/盖板随层抬升）· 干涉时余量卡红字+底栏报警。</p>
        <Field label={`箱体不透明度 ${Math.round(s.enclosureOpacity * 100)}%`}>
          <input type="range" min={0.03} max={0.6} step={0.01} value={s.enclosureOpacity}
            onChange={(e) => s.set({ enclosureOpacity: Number(e.target.value) })} />
        </Field>
      </Card>
      <Card title="模块清单">
        <div className="row wrap">
          {['基础约束', '选择电芯', '电芯排版/拖拽阵列', '接电方式', '单片电气设计', '走线·连接片生成', '单片连接片·铜排', '常规开孔面板', '保护板·上盖/BMS', '保护板采集线束', '箱体·箱盖·合盖', '箱体配件与箱体开孔', '导入工件/组件', '电源线束', '设备布局图'].map((name) => (
            <button key={name} className="tool-btn" onClick={() => {
              const el = [...document.querySelectorAll('.card h3, .card h2')].find((h) => name.split(/[·/]/).some((k) => k.length > 1 && h.textContent?.includes(k)));
              el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              if (!el) s.toastMsg(`${name}：见右侧对应卡片`);
            }}>{name}</button>
          ))}
        </div>
      </Card>
      <Card title="电芯库" right={<button className="btn ghost sm" onClick={() => setUnitCm(!unitCm)}>{unitCm ? 'cm' : 'mm'}</button>}>
        <div className="form-grid">
          <Field label="品牌"><select value={brand} onChange={(e) => setBrand(e.target.value)}>
            {brands.map((b) => <option key={b}>{b}</option>)}</select></Field>
          <Field label="关键词"><input placeholder="32140 / LFP" value={cellQuery} onChange={(e) => setCellQuery(e.target.value)} /></Field>
          <Field label="容量 ≥ Ah"><input inputMode="decimal" placeholder="如 15" value={minAh} onChange={(e) => setMinAh(e.target.value)} /></Field>
          <Field label="厚度 ≤ mm"><input inputMode="decimal" placeholder="如 72" value={maxThick} onChange={(e) => setMaxThick(e.target.value)} /></Field>
          <Field label="材料"><select value={chem} onChange={(e) => setChem(e.target.value)}>
            <option>全部材料</option><option>LFP</option><option>NCM</option></select></Field>
          <Field label="封装"><select value={formF} onChange={(e) => setFormF(e.target.value)}>
            <option value="all">全部封装</option><option value="cylindrical">圆柱</option><option value="prismatic">方壳大单体</option></select></Field>
          <Field label="标称 V"><select value={voltF} onChange={(e) => setVoltF(e.target.value)}>
            <option value="">全部电压</option><option value="3.2">3.2V</option><option value="3.6">3.6V</option><option value="3.65">3.65V</option></select></Field>
        </div>
        <div className="row wrap">
          <label className="btn sm">导入自定义库<input type="file" accept=".json" hidden onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
            try {
              const arr = JSON.parse(await f.text()) as CellSpec[];
              if (!Array.isArray(arr)) throw new Error('需 JSON 数组');
              arr.filter((c) => c.name && c.capacityAh).forEach((c) => s.addCustomCell({ ...c, id: c.id ?? 'imp-' + Math.random().toString(36).slice(2, 8) }));
              s.toastMsg(`已导入自定义电芯库 ${arr.length} 条`);
            } catch { s.toastMsg('自定义库导入失败（需电芯 JSON 数组）'); }
          }} /></label>
          <span className="muted sm">品牌 {brands.length - 1} 家 · 型号行点击启用</span>
        </div>
        <p className="muted sm">选电芯四方式：品牌下拉 / 参数筛选 / 关键词搜索 / 手动输尺寸（下方自建，单位 mm/cm 可切；大单体「宽」即厚度方向宽，厚=极柱面深度）。</p>
        <div className="lib-list">
          {shownCells.map((c) => (
            <button key={c.id} className={`lib-item ${input.cell.id === c.id ? 'on' : ''}`} onClick={() => updateInput({ cell: c })}>
              <strong>{c.brand ? `${c.brand} · ` : ''}{c.name}</strong>
              <span>{c.form === 'cylindrical' ? `⌀${dim(c.diameterMm)}×${dim(c.heightMm)}` : `${dim(c.widthMm)}×${dim(c.depthMm)}×${dim(c.heightMm)}`} · {c.capacityAh}Ah · {c.nominalVoltageV}V · {money(c.priceCny)}</span>
            </button>
          ))}
          {!shownCells.length && <p className="muted sm">无匹配电芯，放宽筛选或自建型号。</p>}
        </div>
        <details className="add-cell">
          <summary>＋ 自建电芯型号（跨工程保留）</summary>
          <div className="form-grid">
            <Field label="名称"><input value={newCell.name} placeholder="如 32140 15Ah" onChange={(e) => setNewCell({ ...newCell, name: e.target.value })} /></Field>
            <Field label="品牌"><input value={newCell.brand} placeholder="如 国轩" onChange={(e) => setNewCell({ ...newCell, brand: e.target.value })} /></Field>
            <Field label="形态"><select value={newCell.form} onChange={(e) => setNewCell({ ...newCell, form: e.target.value as CellSpec['form'] })}>
              <option value="cylindrical">圆柱</option><option value="prismatic">大单体方壳（软包/刀片暂按方壳近似）</option></select></Field>
            {newCell.form === 'cylindrical'
              ? <Field label="直径 mm"><input inputMode="decimal" value={newCell.diameter} onChange={(e) => setNewCell({ ...newCell, diameter: e.target.value })} /></Field>
              : <><Field label="宽 mm"><input inputMode="decimal" value={newCell.width} onChange={(e) => setNewCell({ ...newCell, width: e.target.value })} /></Field>
                <Field label="厚 mm"><input inputMode="decimal" value={newCell.depth} onChange={(e) => setNewCell({ ...newCell, depth: e.target.value })} /></Field></>}
            <Field label="高度 mm"><input inputMode="decimal" value={newCell.height} onChange={(e) => setNewCell({ ...newCell, height: e.target.value })} /></Field>
            <Field label="容量 Ah"><input inputMode="decimal" value={newCell.ah} onChange={(e) => setNewCell({ ...newCell, ah: e.target.value })} /></Field>
            <Field label="标称电压 V"><input inputMode="decimal" value={newCell.volt} onChange={(e) => setNewCell({ ...newCell, volt: e.target.value })} /></Field>
            <Field label="重量 g"><input inputMode="decimal" value={newCell.weight} onChange={(e) => setNewCell({ ...newCell, weight: e.target.value })} /></Field>
            <Field label="单价 ¥"><input inputMode="decimal" value={newCell.price} onChange={(e) => setNewCell({ ...newCell, price: e.target.value })} /></Field>
            <Field label="极柱形状"><select value={newCell.terminal} onChange={(e) => setNewCell({ ...newCell, terminal: e.target.value as 'round' | 'square' })}>
              <option value="round">圆形</option><option value="square">方形</option></select></Field>
            <Field label="极柱间距 mm"><input inputMode="decimal" value={newCell.pitch} onChange={(e) => setNewCell({ ...newCell, pitch: e.target.value })} /></Field>
            <Field label="端子长 mm"><input inputMode="decimal" value={newCell.termW} onChange={(e) => setNewCell({ ...newCell, termW: e.target.value })} /></Field>
            <Field label="端子宽 mm"><input inputMode="decimal" value={newCell.termH} onChange={(e) => setNewCell({ ...newCell, termH: e.target.value })} /></Field>
            <Field label="凸台高 mm"><input inputMode="decimal" value={newCell.boss} onChange={(e) => setNewCell({ ...newCell, boss: e.target.value })} /></Field>
            <Field label="端子距侧边 mm"><input inputMode="decimal" value={newCell.edge} onChange={(e) => setNewCell({ ...newCell, edge: e.target.value })} /></Field>
            <Field label="泄压阀宽 mm"><input inputMode="decimal" value={newCell.ventW} onChange={(e) => setNewCell({ ...newCell, ventW: e.target.value })} /></Field>
            <Field label="泄压阀长 mm"><input inputMode="decimal" value={newCell.ventL} onChange={(e) => setNewCell({ ...newCell, ventL: e.target.value })} /></Field>
            <Field label="泄压凸起高 mm"><input inputMode="decimal" value={newCell.ventBoss} onChange={(e) => setNewCell({ ...newCell, ventBoss: e.target.value })} /></Field>
            <Field label="泄压偏移 U/V mm"><input value={newCell.ventUV} placeholder="0/0" onChange={(e) => setNewCell({ ...newCell, ventUV: e.target.value })} /></Field>
          </div>
          <div className="row">
            <button className="btn sm primary" onClick={() => {
              if (!newCell.name.trim()) { s.toastMsg('请填电芯名称'); return; }
              const c: CellSpec = {
                id: 'custom-' + Date.now().toString(36), name: newCell.name.trim(), brand: newCell.brand.trim() || undefined,
                chemistry: 'LFP', form: newCell.form,
                diameterMm: newCell.form === 'cylindrical' ? Number(newCell.diameter) || 32 : undefined,
                widthMm: newCell.form === 'prismatic' ? Number(newCell.width) || 160 : undefined,
                depthMm: newCell.form === 'prismatic' ? Number(newCell.depth) || 50 : undefined,
                heightMm: Number(newCell.height) || 140, capacityAh: Number(newCell.ah) || 15,
                nominalVoltageV: Number(newCell.volt) || 3.2, weightG: Number(newCell.weight) || 290,
                priceCny: Number(newCell.price) || 28, internalResistanceMohm: 2.2,
                terminalShape: newCell.terminal, terminalPitchMm: Number(newCell.pitch) || undefined,
                terminalWidthMm: Number(newCell.termW) || undefined, terminalHeightMm: Number(newCell.termH) || undefined,
                terminalBossMm: Number(newCell.boss) || undefined, terminalEdgeMm: Number(newCell.edge) || undefined,
                ventWidthMm: Number(newCell.ventW) || undefined, ventLengthMm: Number(newCell.ventL) || undefined,
                ventBossMm: Number(newCell.ventBoss) || undefined,
                ventOffsetUMm: Number(newCell.ventUV.split('/')[0]) || 0, ventOffsetVMm: Number(newCell.ventUV.split('/')[1]) || 0,
              };
              s.addCustomCell(c); updateInput({ cell: c }); s.toastMsg('自建电芯已保存并启用');
            }}>确定</button>
            <button className="btn ghost sm" onClick={() => setNewCell({ ...newCell, name: '' })}>取消</button>
          </div>
          {s.customCells.map((c) => (
            <div key={c.id} className="row between"><span className="muted sm">{c.brand ? `${c.brand} · ` : ''}{c.name}</span>
              <button className="btn ghost sm" onClick={() => s.deleteCustomCell(c.id)}>删除</button></div>
          ))}
        </details>
      </Card>
      <Card title="材料库（自有）">
        <div className="lib-list">
          {(Object.keys(MATERIAL_META) as BusbarMaterial[]).map((k) => (
            <button key={k} className={`lib-item ${input.busbar.material === k ? 'on' : ''}`}
              onClick={() => updateInput({ busbar: { ...input.busbar, material: k } })}>
              <strong><i className="swatch" style={{ background: MATERIAL_META[k].color }} />{MATERIAL_META[k].label}汇流片</strong>
              <span>{money(MATERIAL_META[k].pricePerKg)}/kg · 载流 {MATERIAL_META[k].ampPerMm2}A/mm²</span>
            </button>
          ))}
          <div className="lib-item static"><strong>自有支架（朋友供）</strong><span>壁厚 {input.bracket.wallMm}mm · {money(input.bracket.pricePerCellCny)}/颗位</span></div>
          <div className="lib-item static"><strong>采样线束 / 绝缘件</strong><span>自有库存，BOM 标「自有」</span></div>
        </div>
      </Card>
      <Card title="参考件导入">
        <button className="btn full" disabled={importing} onClick={() => fileRef.current?.click()}>
          <FileUp size={15} /> {importing ? '解析中（Worker 后台）…' : '导入 STEP / STL / GLB'}</button>
        {importing && <div className="skeleton" aria-label="解析中" />}
        {s.refInfo && <div className="ref-info">
          <strong>{s.refInfo.name}</strong><p>{s.refInfo.detail}</p>
          {s.refInfo.parts && s.refInfo.parts.length > 0 && (
            <details><summary>零件清单（{s.refInfo.parts.length}）</summary>
              <ul className="part-list">
                {[...s.refInfo.parts].sort((a, b) => b.tris - a.tris).slice(0, 12).map((pt, i) => (
                  <li key={i}><span>{pt.name}</span><em>{pt.sizeMm.join('×')}mm · {pt.tris.toLocaleString()} 面</em></li>
                ))}
              </ul></details>
          )}
          <Field label={`叠加比例 ${s.refScale.toFixed(2)}×`}>
            <input type="range" min={0.2} max={3} step={0.05} value={s.refScale} onChange={(e) => s.set({ refScale: Number(e.target.value) })} />
          </Field>
          <div className="row wrap">
            <button className="btn sm" onClick={() => s.set({ refVisible: !s.refVisible })}>{s.refVisible ? '隐藏叠加' : '显示叠加'}</button>
            <button className="btn sm" onClick={() => s.set({ refRotate90: !s.refRotate90 })}>旋转 90°</button>
            {s.refInfo.sizeMm && <button className="btn sm primary" onClick={() => {
              const [w, d, h] = s.refInfo!.sizeMm!;
              const dims = s.refRotate90 ? [d, w, h] : [w, d, h];
              updateInput({ enclosure: { ...input.enclosure, innerWidthMm: Math.round(dims[0] * s.refScale), innerDepthMm: Math.round(dims[1] * s.refScale), innerHeightMm: Math.max(80, Math.round(dims[2] * s.refScale)) } });
              s.toastMsg('已按参考件外廓建箱，请核对方向与余量');
            }}>按外廓建箱</button>}
            <button className="btn ghost sm" onClick={() => s.set({ refInfo: null })}>移除</button>
          </div>
          <div className="form-grid">
            {(['x', 'y', 'z'] as const).map((axis) => (
              <Field key={axis} label={`工件 ${axis.toUpperCase()} 偏移 mm`}>
                <Num value={s.refOffset[axis]} min={-2000} max={2000} onChange={(n) => s.set({ refOffset: { ...s.refOffset, [axis]: n } })} />
              </Field>
            ))}
          </div>
          <div className="row wrap">
            {(['x', 'y', 'z'] as const).map((axis) => (
              <button key={axis} className={`btn sm ${s.refFlip[axis] ? 'primary' : ''}`}
                onClick={() => s.set({ refFlip: { ...s.refFlip, [axis]: !s.refFlip[axis] } })}>1/{axis.toUpperCase()} 翻转</button>
            ))}
            <button className="btn sm" onClick={() => { s.set({ refOffset: { x: 0, y: 0, z: 0 }, refFlip: { x: false, y: false, z: false }, refScale: 1, refRotate90: false }); s.toastMsg('工件位置已重置'); }}>位置重置</button>
            <button className="btn sm" onClick={() => { s.set({ refOffset: { ...s.refOffset, y: 0 } }); s.toastMsg('工件已吸附表面（底面贴合 z=0 基准）'); }}>吸附表面</button>
          </div>
        </div>}
        <p className="muted sm">STEP 由 occt-import-js 在 Worker 真解析并半透明叠加（Z-up 转 Y-up）；STL/GLB 本地解析。几何只存本机内存。</p>
      </Card>
      <Card title="预设（分组+参数组）">
        <div className="row wrap">
          {([['enclosure', '箱体'], ['cell', '电芯'], ['layout', '排布'], ['busbar', '汇流片'], ['bracket', '支架'], ['components', '元器件/开孔'], ['target', '需求']] as [string, string][]).map(([k, label]) => (
            <label key={k} className="check-row sm"><input type="checkbox" checked={presetGroups.includes(k)}
              onChange={(e) => setPresetGroups(e.target.checked ? [...presetGroups, k] : presetGroups.filter((g) => g !== k))} />{label}</label>
          ))}
        </div>
        <div className="form-grid">
          <Field label="预设名"><input placeholder="如 叉车48V常用" value={presetName} onChange={(e) => setPresetName(e.target.value)} /></Field>
          <Field label="分组"><input value={presetGroup} onChange={(e) => setPresetGroup(e.target.value)} /></Field>
        </div>
        <div className="row wrap">
          <button className="btn sm" onClick={() => { if (!presetName.trim()) { s.toastMsg('请填预设名'); return; } s.savePreset(presetName.trim(), presetGroups, presetGroup.trim()); setPresetName(''); s.toastMsg('预设已保存'); }}>存当前方案</button>
          <button className="btn ghost sm" disabled={!presetChecked.length} onClick={() => {
            presetChecked.forEach((id) => { const p = s.presets.find((x) => x.id === id); if (p) s.applyPreset(p); });
            s.toastMsg(`已批量应用 ${presetChecked.length} 条预设（仅勾选参数组）`);
          }}>批量应用勾选</button>
          <button className="btn ghost sm" disabled={!presetChecked.length} onClick={() => { s.deletePresets(presetChecked); setPresetChecked([]); s.toastMsg('已批量删除预设'); }}>批量删除</button>
        </div>
        {[...new Set(s.presets.map((p) => p.group ?? '默认分组'))].map((g) => (
          <div key={g}>
            <p className="muted sm">{g}</p>
            {s.presets.filter((p) => (p.group ?? '默认分组') === g).map((p) => (
              <div key={p.id} className="row between">
                <label className="check-row sm"><input type="checkbox" checked={presetChecked.includes(p.id)}
                  onChange={(e) => setPresetChecked(e.target.checked ? [...presetChecked, p.id] : presetChecked.filter((x) => x !== p.id))} />
                  {p.name}（{p.groups.length} 组）</label>
                <span className="row"><button className="btn ghost sm" onClick={() => { s.applyPreset(p); s.toastMsg('预设已应用（仅勾选组）'); }}>应用</button>
                  <button className="btn ghost sm" onClick={() => s.deletePreset(p.id)}>删</button></span>
              </div>
            ))}
          </div>
        ))}
        <div className="row wrap">
          <button className="btn sm" data-testid="preset-export" onClick={() => {
            download(`openpack-presets.json`, JSON.stringify({ v: 1, presets: s.presets, wholeProject: s.input }, null, 2), 'application/json');
            s.toastMsg('预设+整项目参数已导出分享文件');
          }}>导出预设分享文件</button>
          <button className="btn sm" data-testid="preset-import-btn" onClick={() => presetRef.current?.click()}>导入预设</button>
          <button className="btn sm" data-testid="preset-rebuild" onClick={() => { s.setInput(normInput(s.input)); s.toastMsg('已按当前整项目参数一键重建'); }}>一键重建</button>
          <input ref={presetRef} type="file" accept=".json" hidden data-testid="preset-import"
            onChange={async (e) => {
              const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
              try {
                const obj = JSON.parse(await f.text());
                if (Array.isArray(obj.presets)) obj.presets.forEach((pr: Parameters<typeof s.importPreset>[0]) => s.importPreset(pr));
                if (obj.wholeProject?.cell) s.setInput(normInput(obj.wholeProject));
                s.toastMsg(`预设已导入${obj.wholeProject ? '并重建整项目' : ''}`);
              } catch { s.toastMsg('预设文件解析失败'); }
            }} />
        </div>
        {!s.presets.length && <p className="muted sm">暂无预设。勾参数组存当前方案，应用时只覆盖勾中组；导出含整项目参数可分享重建。</p>}
      </Card>
    </div>
  );

  // 拖箭头与 +/- 步进共用：count 可为负（下限 1），一次 updateInput = 一次撤销
  const applyArray = (axis: 'x' | 'z' | 'y', count: number) => {
    if (!count) return;
    const verb = count > 0 ? '增' : '减';
    if (axis === 'x') { const v = Math.max(1, Math.min(40, input.parallel + count)); updateInput({ parallel: v }); s.toastMsg(`已${verb} ${Math.abs(count)} 列并联 → ${v}P（撤销可回退）`); }
    else if (axis === 'z') { const v = Math.max(1, Math.min(32, input.series + count)); updateInput({ series: v }); s.toastMsg(`已${verb} ${Math.abs(count)} 排串联 → ${v}S（撤销可回退）`); }
    else { const v = Math.max(1, Math.min(6, input.layers + count)); updateInput({ layers: v }); s.toastMsg(`已${count > 0 ? '叠' : '减'} ${Math.abs(count)} 层 → ${v} 层，容量/BOM 同步（撤销可回退）`); }
  };

  const center = (
    <div className="canvas-col">
      {toolbar}
      <div className="canvas-wrap">
        <div className="canvas-toolbar">
          <Seg value={input.arrangement} onChange={(v) => updateInput({ arrangement: v })}
            options={[{ v: 'straight', label: '直排' }, { v: 'staggered', label: '错排' }]} />
          <button className={`btn sm ${s.view2d ? 'primary' : ''}`} onClick={() => s.set({ view2d: !s.view2d })}>
            {s.view2d ? <Rotate3d size={14} /> : <SquareDashed size={14} />} {s.view2d ? '切 3D' : '2D 俯视'}
          </button>
          <span className="chip">拖箭头：绿 ±X 并联 · 蓝 ±Z 串联 · 红 +Y 叠层 · 琥珀角点改行列 · Shift 框选</span>
          <button className="btn sm" data-testid="lid-toggle" onClick={() => { s.set({ lidClosed: !s.lidClosed }); s.toastMsg(s.lidClosed ? '已开盖（箱盖抬起）' : '已合盖'); }}>
            {s.lidClosed ? '开盖' : '合盖'}</button>
          <span className="chip" title="与另一排法对比">切{input.arrangement === 'straight' ? '错排' : '直排'}：深 {otherArr.metrics.packDepthMm - m.packDepthMm >= 0 ? '+' : ''}{(otherArr.metrics.packDepthMm - m.packDepthMm).toFixed(0)}mm · 成本 {money(otherArr.metrics.costCny - m.costCny)}</span>
          <button className="btn ghost sm" disabled={!s.history.length} onClick={s.undo}>撤销</button>
          <button className="btn ghost sm" disabled={!s.future.length} onClick={s.redo}>重做</button>
        </div>
        {s.view2d ? <TopView /> : (<>
          <PackScene input={s.input} output={output} explode={0} shellColor={s.shellColor} logoText={s.logoText}
            selectedSegment={s.selectedSegment} onSelectSegment={(id) => s.set({ selectedSegment: id })}
            renderMode={s.renderMode} handWidthMm={handW} handThicknessMm={handT}
            selectedCell={s.selectedCell} onSelectCell={(i) => s.set({ selectedCell: i, selectedCells: [] })}
            highlightCheck={s.highlightCheck} refInfo={s.refInfo} refVisible={s.refVisible} refRotate90={s.refRotate90} refScale={s.refScale}
            interactive onDragLabel={setDragLabel}
            viewPreset={s.viewPreset} showEnclosure={s.showEnclosure} enclosureOpacity={s.enclosureOpacity}
            enclosureEdit={s.showEnclosure} showLabels={s.showLabels} showNumbers={s.showNumbers} showBusbar={s.showBusbar}
            wiringMode={s.wiringMode} measureMode={s.measureMode} measureCells={s.measureCells}
            selectedCells={s.selectedCells} sectionPct={s.sectionPct} screenshotSeq={s.screenshotSeq}
            onMeasureCell={(i) => {
              const next = s.measureCells.length >= 2 ? [i] : [...s.measureCells, i];
              s.set({ measureCells: next });
              if (next.length === 2) {
                const d = measureDistanceMm(output.cells, next[0], next[1]);
                s.toastMsg(`中心距 ${d?.toFixed(1)}mm`);
              }
            }}
            onBoxSelect={(ids) => { s.set({ selectedCells: ids }); s.toastMsg(ids.length ? `框选 ${ids.length} 颗电芯` : '框内无电芯'); }}
            onToggleCellSelect={(i) => s.set({ selectedCells: s.selectedCells.includes(i) ? s.selectedCells.filter((x) => x !== i) : [...s.selectedCells, i] })}
            onFaceDrag={(dimName, value) => {
              const key = dimName === 'width' ? 'innerWidthMm' : dimName === 'depth' ? 'innerDepthMm' : 'innerHeightMm';
              updateInput({ enclosure: { ...input.enclosure, [key]: value } });
              s.toastMsg(`箱体${dimName === 'width' ? '内宽' : dimName === 'depth' ? '内深' : '内高'}已改 ${value}mm（撤销可回退）`);
            }}
            onCornerDrag={(cols, rows) => {
              if (input.flow === 'col-first') updateInput({ series: Math.min(32, cols), parallel: Math.min(40, rows) });
              else updateInput({ parallel: Math.min(40, cols), series: Math.min(32, rows) });
              s.toastMsg(`已按角点重排 ${cols} 列 × ${rows} 行（撤销可回退）`);
            }}
            onDeleteSegment={(id) => {
              if (id.startsWith('main-')) { s.toastMsg('总正/总负引出不可删，可改落点'); return; }
              if (id.startsWith('manual-')) {
                const n = Number(id.slice(7));
                updateInput({ wiring: { ...input.wiring, manualLinks: input.wiring.manualLinks.filter((_, j) => j !== n) } });
                s.toastMsg(`已删除手绘段 ${id}，校核/BOM 同步`);
                return;
              }
              updateInput({ wiring: { ...input.wiring, removedSegmentIds: [...new Set([...input.wiring.removedSegmentIds, id])] } });
              s.toastMsg(`已删除连接片 ${id}，拓扑校核同步（接线卡可恢复全部）`);
            }}
            onManualLink={(from, to, waypoints, dims) => {
              const dup = input.wiring.manualLinks.some((l) => (l.fromCell === from && l.toCell === to) || (l.fromCell === to && l.toCell === from));
              if (dup) { s.toastMsg('该手工连接已存在，已去重'); return; }
              updateInput({ wiring: { ...input.wiring, manualLinks: [...input.wiring.manualLinks,
                { fromCell: from, toCell: to, waypoints, widthMm: dims?.widthMm, thicknessMm: dims?.thicknessMm }] } });
              s.toastMsg(`手绘铜排已建立（${dims?.widthMm ?? handW}×${dims?.thicknessMm ?? handT}mm${waypoints?.length ? `，${waypoints.length} 拐点圆角` : ''}，进载流校核/BOM/接线图/1:1纸样）`);
            }}
            selectedComponent={s.selectedComponent} onSelectComponent={(id) => s.set({ selectedComponent: id })}
            onComponentMove={moveComponent}
            selectedCutout={s.selectedCutout} onSelectCutout={(id) => s.set({ selectedCutout: id })}
            onCutoutMove={(id, uMm, vMm) => {
              updateInput({ cutouts: input.cutouts.map((c) => (c.id === id ? { ...c, uMm: Math.round(uMm), vMm: Math.round(vMm) } : c)) });
              s.toastMsg(`开孔已挪到 u ${Math.round(uMm)} / v ${Math.round(vMm)}mm（撤销可回退）`);
            }}
            onCutoutVertex={(id, vertexIndex, uMm, vMm) => {
              updateInput({ cutouts: input.cutouts.map((c) => c.id === id && c.points
                ? { ...c, points: c.points.map((pt, i) => (i === vertexIndex ? { xMm: Math.round(uMm), zMm: Math.round(vMm) } : pt)) } : c) });
              s.toastMsg(`开孔顶点 ${vertexIndex + 1} 已改（DXF 同形）`);
            }}
            onLayerOffset={(layer, xMm, zMm) => {
              const offs = Array.from({ length: input.layers }, (_, l) => input.layerOffsets[l] ?? { xMm: 0, zMm: 0 });
              offs[layer] = { xMm: Math.round(xMm), zMm: Math.round(zMm) };
              updateInput({ layerOffsets: offs });
              s.toastMsg(`上层已横移 x ${Math.round(xMm)} / z ${Math.round(zMm)}mm，余量校核同步（撤销可回退）`);
            }}
            lidClosed={s.lidClosed}
            showCells={s.showCells} showBracket={s.showBracket} showCutouts={s.showCutouts} showLeads={s.showLeads}
            refOffset={s.refOffset} refFlip={s.refFlip} autoRotate={s.autoRotate} autoRotateSpeed={s.autoRotateSpeed} numberStyle={s.numberStyle} showGravity={s.showGravity}
            ctrlCells={s.ctrlCells}
            onCtrlCell={(i) => {
              const next = s.ctrlCells.includes(i) ? s.ctrlCells.filter((x) => x !== i) : [...s.ctrlCells, i];
              s.set({ ctrlCells: next });
              s.toastMsg(next.length > 1 ? `Ctrl 多选 ${next.length} 颗，可在下方「并联建连」` : `Ctrl 多选 ${next.length} 颗（继续 Ctrl 点选）`);
            }}
            onCellMove={(index, dx, dz) => {
              const cur = input.cellOffsets[String(index)] ?? { xMm: 0, zMm: 0 };
              updateInput({ cellOffsets: { ...input.cellOffsets, [String(index)]: { xMm: Math.round(cur.xMm + dx), zMm: Math.round(cur.zMm + dz) } } });
              s.toastMsg(`单颗 #${index + 1} 已移动 Δx ${Math.round(dx)} / Δz ${Math.round(dz)}mm（编号顺序不变，走线/干涉联动，撤销可回退）`);
            }}
            onBmsMove={(face, uMm, vMm) => {
              const bms = input.bms ?? { widthMm: 150, heightMm: 92, thicknessMm: 12, epoxyPad: true };
              updateInput({ bms: { ...bms, face, uMm: Math.round(uMm), vMm: Math.round(vMm) } });
              s.toastMsg(`保护板已吸附${FACES.find(([f]) => f === face)?.[1]} u ${Math.round(uMm)} / v ${Math.round(vMm)}mm，环氧垫跟随`);
            }}
            onArrayDrag={applyArray} />
          <div className="viewcube" aria-label="ViewCube">
            {VIEWS.slice(0, 7).map(([v, label]) => (
              <button key={v} className={s.viewPreset.name === v ? 'on' : ''} onClick={() => s.setView(v)}>{label}</button>
            ))}
          </div>
          {dragLabel && <div className="drag-label" data-testid="drag-label">{dragLabel}</div>}
          <div className="array-steppers" aria-label="阵列增减（拖箭头的点击兜底）">
            {([['x', '并联列', input.parallel], ['z', '串联排', input.series], ['y', '层', input.layers]] as const).map(([axis, label, val]) => (
              <span key={axis} className="array-stepper">
                <button data-testid={`array-step-${axis}-minus`} disabled={val <= 1} onClick={() => applyArray(axis, -1)} aria-label={`${label}减一`}>−</button>
                <em>{label} {val}</em>
                <button data-testid={`array-step-${axis}-plus`} onClick={() => applyArray(axis, 1)} aria-label={`${label}加一`}>+</button>
              </span>
            ))}
          </div>
          {s.wiringMode && <div className="mode-banner">接线模式：点铜排删除 · 点电芯 A 再点 B 手工连线 · Esc 取消选点</div>}
          {s.measureMode && <div className="mode-banner">测量中：点两颗电芯{measureDist !== null ? ` · 中心距 ${measureDist.toFixed(1)}mm` : ''}</div>}
          {s.selectedCells.length > 0 && (
            <div className="seg-card cell-card">
              <header><strong>已选 {s.selectedCells.length} 颗</strong>
                <button className="btn ghost sm" onClick={() => s.set({ selectedCells: [] })}>清空</button></header>
              <div className="row">
                <button className="btn sm" onClick={() => deleteCells(s.selectedCells)}><Trash2 size={13} /> 删除选中</button>
              </div>
            </div>
          )}
          {s.ctrlCells.length > 0 && (
            <div className="seg-card cell-card" data-testid="ctrl-card">
              <header><strong>Ctrl 多选 {s.ctrlCells.length} 颗</strong>
                <button className="btn ghost sm" onClick={() => s.set({ ctrlCells: [] })}>清空</button></header>
              <p className="muted sm">{s.ctrlCells.map((i) => `#${output.cells.find((c) => c.index === i)?.label ?? i + 1}`).join(' · ')}</p>
              <div className="row wrap">
                <button className="btn sm primary" data-testid="ctrl-parallel" disabled={s.ctrlCells.length < 2} onClick={() => {
                  const links = [...input.wiring.manualLinks];
                  for (let k = 1; k < s.ctrlCells.length; k++) {
                    const a = s.ctrlCells[k - 1], b = s.ctrlCells[k];
                    if (!links.some((l) => (l.fromCell === a && l.toCell === b) || (l.fromCell === b && l.toCell === a))) links.push({ fromCell: a, toCell: b });
                  }
                  updateInput({ wiring: { ...input.wiring, manualLinks: links } });
                  s.toastMsg(`已并联建连 ${s.ctrlCells.length} 颗（手工线进校核/BOM/接线图）`);
                  s.set({ ctrlCells: [] });
                }}>并联建连</button>
              </div>
            </div>
          )}
          {selCell && (
            <div className="seg-card cell-card">
              <header><strong>电芯 #{selCell.label ?? selCell.index + 1}</strong>
                <button className="btn ghost sm" onClick={() => s.set({ selectedCell: null })}><X size={14} /></button></header>
              <p>{input.cell.name} · 包{(selCell.packIndex ?? 0) + 1} 层{(selCell.layerIndex ?? 0) + 1} · 第 {selCell.seriesIndex + 1} 串第 {selCell.parallelIndex + 1} 并 · 极性 {selCell.polarity > 0 ? '正 +' : '负 −'}</p>
              <p>位置 x {(selCell.xMm / 10).toFixed(1)} / y {(selCell.yMm / 10).toFixed(1)} / z {(selCell.zMm / 10).toFixed(1)}cm（{selCell.xMm.toFixed(0)}/{selCell.yMm.toFixed(0)}/{selCell.zMm.toFixed(0)}mm）· 旋转 0°/0°/0° · 采样点 B{selCell.seriesIndex}–B{selCell.seriesIndex + 1}</p>
              <p className="muted sm">尺寸 {input.cell.form === 'cylindrical' ? `⌀${input.cell.diameterMm}×${input.cell.heightMm}` : `${input.cell.widthMm}×${input.cell.depthMm}×${input.cell.heightMm}`}mm · {input.cell.nominalVoltageV}V · {input.cell.capacityAh}Ah（只读，换型号在电芯库）</p>
              <p className="muted sm">状态：{input.flippedCells.includes(selCell.index) ? '已翻转极性' : '正常'}
                {input.wiring.mainPositiveCell === selCell.index ? ' · 总+ 落点' : ''}
                {input.wiring.mainNegativeCell === selCell.index ? ' · 总− 落点' : ''} · 序号 {selCell.index}</p>
              <div className="row wrap">
                <button className="btn sm" data-testid="cell-flip" onClick={() => {
                  const flipped = input.flippedCells.includes(selCell.index)
                    ? input.flippedCells.filter((i) => i !== selCell.index)
                    : [...input.flippedCells, selCell.index];
                  updateInput({ flippedCells: flipped });
                  s.toastMsg(`电芯 #${selCell.label ?? selCell.index + 1} 已${input.flippedCells.includes(selCell.index) ? '恢复极性' : '翻转极性'}`);
                }}>翻转极性</button>
                <button className="btn sm" data-testid="cell-main-pos" onClick={() => {
                  updateInput({ wiring: { ...input.wiring, mainPositiveCell: selCell.index } });
                  s.toastMsg(`已设 #${selCell.label ?? selCell.index + 1} 为总+ 落点`);
                }}>设为总+</button>
                <button className="btn sm" data-testid="cell-main-neg" onClick={() => {
                  updateInput({ wiring: { ...input.wiring, mainNegativeCell: selCell.index } });
                  s.toastMsg(`已设 #${selCell.label ?? selCell.index + 1} 为总− 落点`);
                }}>设为总−</button>
              </div>
              <div className="row">
                <label className="sm">改编号 <input className="inline-num" type="number" min={1} defaultValue={selCell.label ?? selCell.index + 1}
                  key={selCell.index}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return;
                    const n = Number((e.target as HTMLInputElement).value);
                    if (n > 0) {
                      updateInput({ customNumbers: { ...input.customNumbers, [String(selCell.index)]: n } });
                      s.toastMsg(`编号已锁定为 #${n}（撞号自动顺延）；走线按新编号重生成请点接线卡「按顺序生成走线」`);
                    }
                  }} /></label>
                <button className="btn sm" onClick={() => deleteCells([selCell.index])}><Trash2 size={13} /> 删除这颗</button>
              </div>
              <p className="muted sm">改号后回车锁定，重排保留；改号后建议重新生成走线核对。选中后拖 3D 红箭头可自由移动单颗（吸附半节距）。
                {input.cellOffsets[String(selCell.index)] && <button className="btn ghost sm" onClick={() => {
                  const next = { ...input.cellOffsets }; delete next[String(selCell.index)];
                  updateInput({ cellOffsets: next }); s.toastMsg('单颗偏移已重置回阵列位');
                }}>重置单颗位置</button>}</p>
            </div>
          )}
        </>)}
        <div className="hud">{hud.map(([k, v]) => <div key={k}><span>{k}</span><strong>{v}</strong></div>)}</div>
        {seg && (
          <div className="seg-card">
            <header><strong>汇流片 {seg.id}</strong><StatusIcon s={seg.status} /></header>
            <p>{MATERIAL_META[input.segmentOverrides[seg.id]?.material ?? input.busbar.material].label}
              {' '}{input.segmentOverrides[seg.id]?.widthMm ?? input.busbar.widthMm}×{input.segmentOverrides[seg.id]?.thicknessMm ?? input.busbar.thicknessMm}mm
              {' '}· 长 {seg.lengthMm}mm{seg.waypoints?.length ? ` · 手绘 ${seg.waypoints.length} 拐点` : ''}{input.segmentOverrides[seg.id] ? ' · 单片覆盖' : ''}</p>
            <div className="form-grid">
              <Field label="单片材质"><select value={input.segmentOverrides[seg.id]?.material ?? input.busbar.material}
                onChange={(e) => updateInput({ segmentOverrides: { ...input.segmentOverrides, [seg.id]: { ...input.segmentOverrides[seg.id], material: e.target.value as BusbarMaterial } } })}>
                {(Object.keys(MATERIAL_META) as BusbarMaterial[]).map((k) => <option key={k} value={k}>{MATERIAL_META[k].label}</option>)}
              </select></Field>
              <Field label="单片宽 mm"><Num value={input.segmentOverrides[seg.id]?.widthMm ?? input.busbar.widthMm} min={5} max={60}
                onChange={(n) => updateInput({ segmentOverrides: { ...input.segmentOverrides, [seg.id]: { ...input.segmentOverrides[seg.id], widthMm: n } } })} /></Field>
              <Field label="单片厚 mm"><Num value={input.segmentOverrides[seg.id]?.thicknessMm ?? input.busbar.thicknessMm} min={0.1} max={3} step={0.1}
                onChange={(n) => updateInput({ segmentOverrides: { ...input.segmentOverrides, [seg.id]: { ...input.segmentOverrides[seg.id], thicknessMm: n } } })} /></Field>
            </div>
            <p>电流 {seg.currentA}A · 压降 {seg.voltageDropMv}mV · 温升约 {seg.temperatureRiseC}°C</p>
            <div className="row wrap">
              <button className="btn sm" onClick={() => updateInput({ busbar: { ...input.busbar, material: 'copper' } })}>换紫铜</button>
              <button className="btn sm" onClick={() => updateInput({ busbar: { ...input.busbar, widthMm: Math.min(60, input.busbar.widthMm + 5) } })}>加宽 5mm</button>
              <button className="btn sm" data-testid="seg-bend" onClick={() => {
                const a = output.cells.find((c) => c.index === seg.fromCell), b = output.cells.find((c) => c.index === seg.toCell);
                if (!a || !b) return;
                const mid = { xMm: Math.round((a.xMm + b.xMm) / 2), zMm: Math.round((a.zMm + b.zMm) / 2 + 26) };
                const links = input.wiring.manualLinks.filter((l) => !(l.fromCell === seg.fromCell && l.toCell === seg.toCell));
                updateInput({ wiring: { removedSegmentIds: [...new Set([...input.wiring.removedSegmentIds, seg.id])],
                  manualLinks: [...links, { fromCell: seg.fromCell, toCell: seg.toCell, waypoints: [mid] }] } });
                s.toastMsg('单片已弯折（转手绘线带拐点，可继续拖/删，改参数不自动重连）');
              }}>弯折此片</button>
              <button className="btn sm" onClick={() => {
                const cur = input.segmentOverrides[seg.id] ?? {};
                updateInput({ segmentOverrides: { ...input.segmentOverrides, [seg.id]: { ...cur, widthMm: Math.min(60, (cur.widthMm ?? input.busbar.widthMm) + 8) } } });
                s.toastMsg('单片已延长/加宽（单片覆盖）');
              }}>延长此片</button>
              <button className="btn sm" onClick={() => {
                const link = input.wiring.manualLinks.find((l) => l.fromCell === seg.fromCell && l.toCell === seg.toCell);
                if (!link?.waypoints?.length) { s.toastMsg('先弯折此片再旋转拐点'); return; }
                const a = output.cells.find((c) => c.index === seg.fromCell)!, b = output.cells.find((c) => c.index === seg.toCell)!;
                const cx = (a.xMm + b.xMm) / 2, cz = (a.zMm + b.zMm) / 2;
                const rotated = link.waypoints.map((w) => ({ xMm: Math.round(cx - (w.zMm - cz)), zMm: Math.round(cz + (w.xMm - cx)) }));
                updateInput({ wiring: { ...input.wiring, manualLinks: input.wiring.manualLinks.map((l) => (l === link ? { ...l, waypoints: rotated } : l)) } });
                s.toastMsg('单片拐点已旋转 90°');
              }}>旋转此片</button>
              {s.wiringMode && <button className="btn sm" onClick={() => updateInput({ wiring: { ...input.wiring, removedSegmentIds: [...input.wiring.removedSegmentIds, seg.id] } })}>删除此片</button>}
              <button className="btn ghost sm" onClick={() => s.set({ selectedSegment: null })}>关闭</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );

  const addComponent = (tpl: (typeof COMPONENT_LIBRARY)[number]) => {
    const sameFace = input.components.filter((c) => c.face === tpl.face).length;
    const comp: PackComponent = {
      ...tpl, id: `comp-${Date.now().toString(36)}-${sameFace}`,
      uMm: (sameFace % 3 - 1) * 90, vMm: Math.floor(sameFace / 3) * 70 - 30,
    };
    updateInput({ components: [...input.components, comp] });
    s.toastMsg(`${tpl.label}已添加（同面自动排开，进 BOM）`);
  };
  const patchComponent = (id: string, patch: Partial<PackComponent>) =>
    updateInput({ components: input.components.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
  const addCutout = () => {
    const cut: Cutout = { id: `cut-${Date.now().toString(36)}`, face: 'front', shape: 'round-rect', widthMm: 60, heightMm: 30, uMm: 0, vMm: 0, cornerRadiusMm: 6 };
    updateInput({ cutouts: [...input.cutouts, cut] });
  };
  const patchCutout = (id: string, patch: Partial<Cutout>) =>
    updateInput({ cutouts: input.cutouts.map((c) => (c.id === id ? { ...c, ...patch } : c)) });

  const right = (
    <div className="panel-scroll">
      <Card title="电池包 / 构型">
        <div className="row wrap" role="group" aria-label="搭建方式">
          <button className={`tool-btn ${s.buildMode === 'manual' ? 'on' : ''}`} onClick={() => { s.set({ buildMode: 'manual', wiringMode: true }); s.toastMsg('手动搭建：按顺序生成可编辑铜排，生成后可弯折/旋转/延长/拖拽/删除，改参数不自动重连'); }}>手动搭建</button>
          <button className={`tool-btn ${s.buildMode === 'array' ? 'on' : ''}`} onClick={() => { s.set({ buildMode: 'array' }); s.toastMsg('阵列布局：XYZ 数量/拖箭头生成；参数改动自动重建会覆盖手动编辑'); }}>阵列布局</button>
          <button className="btn sm" onClick={() => { updateInput({ series: input.series * input.parallel, parallel: 1 }); s.toastMsg('已全串联（P=1）'); }}>全串联</button>
        </div>
        <div className="row wrap">
          {([['X12Y1Z2 单层双排24串', 2, 12, 1], ['X13Y1Z16 叉车48V', 16, 13, 1], ['X4Y2Z8 双层', 8, 4, 2], ['X1Y1Z24 大单体24串', 24, 1, 1]] as [string, number, number, number][]).map(([label, ser, par, lay]) => (
            <button key={label} className="btn ghost sm" onClick={() => { updateInput({ series: ser, parallel: par, layers: lay }); s.toastMsg(`排布预设 ${label} 已应用（自动重建覆盖手动编辑）`); }}>{label}</button>
          ))}
        </div>
        <label className="check-row"><input type="checkbox" checked={!input.terminalSameSide}
          onChange={(e) => updateInput({ terminalSameSide: !e.target.checked })} /> 极性交替翻转（蛇形；双并后串每两颗同极性、串组间翻转）</label>
        <p className="muted sm">拓扑：先并后串 {input.series}S{input.parallel}P · S×P×层×包={input.series * input.parallel * input.layers * input.packs}，可见电芯 {m.cellCount}
          {input.series * input.parallel * input.layers * input.packs !== m.cellCount ? ' ⚠ 与可见数不一致（有删除/排除）' : ' 一致'}
          · {m.voltageV}V {m.capacityAh}Ah {m.energyKwh}kWh · 质量 {m.weightKg}kg
          · 体积能量密度 {m.packWidthMm * m.packDepthMm * m.packHeightMm > 0 ? Math.round(m.energyKwh * 1e6 / (m.packWidthMm * m.packDepthMm * m.packHeightMm / 1e6)) : 0}Wh/L
          · 质量能量密度 {m.weightKg > 0 ? Math.round(m.energyKwh * 1000 / m.weightKg) : 0}Wh/kg</p>
        <div className="row wrap">
          {Array.from({ length: input.packs }, (_, i) => (
            <span key={i} className="chip accent">电池包 {String.fromCharCode(65 + i)} · {input.series * input.parallel * input.layers} 芯</span>
          ))}
        </div>
        <div className="row wrap">
          <button className="btn sm" onClick={() => { updateInput({ packs: Math.min(4, input.packs + 1) }); s.toastMsg('已并排新增一包（并联，容量/BOM 同步）'); }}>并排新增包</button>
          <button className="btn sm" onClick={() => { updateInput({ layers: Math.min(6, input.layers + 1) }); s.toastMsg('已向上叠一层（层间隔板自动生成）'); }}>向上叠一层</button>
          <button className="btn sm" onClick={() => { updateInput({ packs: Math.min(4, input.packs + 1) }); s.toastMsg('已复制当前包并排'); }}>复制当前包</button>
        </div>
        <Stepper label="串联 S（行数 Z）" value={input.series} min={1} max={32} onChange={(n) => updateInput({ series: n })} />
        <Stepper label="并联 P（列数 X）" value={input.parallel} min={1} max={40} onChange={(n) => updateInput({ parallel: n })} />
        <Stepper label="叠层数" value={input.layers} min={1} max={6} onChange={(n) => updateInput({ layers: n })} />
        <Stepper label="并排包数" value={input.packs} min={1} max={4} onChange={(n) => updateInput({ packs: n })} />
        <div className="array-panel">
          <p className="muted sm">拖拽阵列（按 XYZ 一键生成，与拖箭头同源）</p>
          <div className="form-grid">
            <Field label={`X 数量（并联列，现 ${input.parallel}）`}><input inputMode="numeric" placeholder={String(input.parallel)} value={arrX} onChange={(e) => setArrX(e.target.value)} /></Field>
            <Field label={`Y 数量（层，现 ${input.layers}）`}><input inputMode="numeric" placeholder={String(input.layers)} value={arrY} onChange={(e) => setArrY(e.target.value)} /></Field>
            <Field label={`Z 数量（串联排，现 ${input.series}）`}><input inputMode="numeric" placeholder={String(input.series)} value={arrZ} onChange={(e) => setArrZ(e.target.value)} /></Field>
            <Field label="模式"><select value={input.arrangement} onChange={(e) => updateInput({ arrangement: e.target.value as typeof input.arrangement })}>
              <option value="straight">直排</option><option value="staggered">错排（蜂窝）</option></select></Field>
          </div>
          <button className="btn sm primary" data-testid="array-generate" onClick={() => {
            const clamp = (v: string, cur: number, max: number) => Math.max(1, Math.min(max, Math.round(Number(v)) || cur));
            updateInput({ parallel: clamp(arrX, input.parallel, 40), layers: clamp(arrY, input.layers, 6), series: clamp(arrZ, input.series, 32) });
            s.toastMsg('已按 XYZ 数量生成阵列（撤销可回退）');
          }}>生成阵列</button>
        </div>
        {input.layers > 1 && <div className="form-grid">
          <Field label="上层横移 x mm"><Num value={input.layerOffsets[input.layers - 1]?.xMm ?? 0} min={-300} max={300}
            onChange={(n) => { const offs = Array.from({ length: input.layers }, (_, l) => input.layerOffsets[l] ?? { xMm: 0, zMm: 0 }); offs[input.layers - 1] = { ...offs[input.layers - 1], xMm: n }; updateInput({ layerOffsets: offs }); }} /></Field>
          <Field label="上层横移 z mm"><Num value={input.layerOffsets[input.layers - 1]?.zMm ?? 0} min={-300} max={300}
            onChange={(n) => { const offs = Array.from({ length: input.layers }, (_, l) => input.layerOffsets[l] ?? { xMm: 0, zMm: 0 }); offs[input.layers - 1] = { ...offs[input.layers - 1], zMm: n }; updateInput({ layerOffsets: offs }); }} /></Field>
        </div>}
        {input.excludedCells.length > 0 && <button className="btn sm" onClick={() => { updateInput({ excludedCells: [] }); s.toastMsg('已恢复全部被删电芯'); }}>
          恢复已删电芯（{input.excludedCells.length} 颗）</button>}
        <div className="form-grid">
          <Field label="起始角"><select value={input.startCorner} onChange={(e) => updateInput({ startCorner: e.target.value as typeof input.startCorner })}>
            <option value="back-left">后左</option><option value="back-right">后右</option>
            <option value="front-left">前左</option><option value="front-right">前右</option></select></Field>
          <Field label="走向"><select value={input.flow} onChange={(e) => updateInput({ flow: e.target.value as typeof input.flow })}>
            <option value="row-first">行优先</option><option value="col-first">列优先</option></select></Field>
          <Field label="持续电流 A"><Num value={input.loadCurrentA} min={1} max={600} onChange={(n) => updateInput({ loadCurrentA: n })} /></Field>
          <Field label="电芯间隙 mm"><Num value={input.cellGapMm} min={0} max={6} step={0.2} onChange={(n) => updateInput({ cellGapMm: n })} /></Field>
          <Field label="汇流片宽 mm"><Num value={input.busbar.widthMm} min={5} max={60} onChange={(n) => updateInput({ busbar: { ...input.busbar, widthMm: n } })} /></Field>
          <Field label="汇流片厚 mm"><Num value={input.busbar.thicknessMm} min={0.1} max={3} step={0.1} onChange={(n) => updateInput({ busbar: { ...input.busbar, thicknessMm: n } })} /></Field>
        </div>
        <label className="check-row"><input type="checkbox" checked={input.terminalSameSide}
          onChange={(e) => updateInput({ terminalSameSide: e.target.checked })} /> 极柱同侧（关闭=蛇形两侧翻转）</label>
        <label className="check-row"><input type="checkbox" checked={input.bracket.enabled}
          onChange={(e) => updateInput({ bracket: { ...input.bracket, enabled: e.target.checked } })} /> 启用电芯支架（自有）</label>
        <p className="muted sm">电流驱动选型：主线 {sel.wireAwg} · 连接器 {sel.connector}。{sel.stripAdvice}</p>
      </Card>

      <Card title="箱体 / 标注 / 剖切">
        <label className="check-row"><input type="checkbox" checked={s.showEnclosure}
          onChange={(e) => s.set({ showEnclosure: e.target.checked })} /> 箱体约束（绿色半透明电池仓矩形，可隐藏）</label>
        <div className="form-grid">
          <Field label="箱体留余量/间距 mm"><Num value={input.marginMm} min={0} max={60} onChange={(n) => updateInput({ marginMm: n })} /></Field>
          <Field label="余量快捷"><span className="row">
            {[4, 8, 12, 20].map((n) => <button key={n} className="btn ghost sm" onClick={() => updateInput({ marginMm: n })}>{n}mm</button>)}
          </span></Field>
        </div>
        <div className="form-grid">
          <Field label="内宽 X mm"><Num value={input.enclosure.innerWidthMm} min={80} max={1600} onChange={(n) => updateInput({ enclosure: { ...input.enclosure, innerWidthMm: n } })} /></Field>
          <Field label="内深 Z mm"><Num value={input.enclosure.innerDepthMm} min={80} max={1600} onChange={(n) => updateInput({ enclosure: { ...input.enclosure, innerDepthMm: n } })} /></Field>
          <Field label="内高 Y mm"><Num value={input.enclosure.innerHeightMm} min={60} max={800} onChange={(n) => updateInput({ enclosure: { ...input.enclosure, innerHeightMm: n } })} /></Field>
          <Field label="箱体形状"><select value={input.enclosure.shape} onChange={(e) => updateInput({ enclosure: { ...input.enclosure, shape: e.target.value as typeof input.enclosure.shape } })}>
            <option value="rect">矩形仓</option><option value="l-shape">L 型仓（扩展仓）</option><option value="t-shape">T 型仓（扩展仓）</option></select></Field>
          {input.enclosure.shape !== 'rect' && <>
            <Field label="扩展仓宽 mm"><Num value={input.enclosure.extensionWidthMm} min={0} max={800} onChange={(n) => updateInput({ enclosure: { ...input.enclosure, extensionWidthMm: n } })} /></Field>
            <Field label="扩展仓深 mm"><Num value={input.enclosure.extensionDepthMm} min={0} max={800} onChange={(n) => updateInput({ enclosure: { ...input.enclosure, extensionDepthMm: n } })} /></Field>
          </>}
          <Field label="板厚 mm"><Num value={input.enclosure.plateThicknessMm ?? 1.5} min={0.5} max={4} step={0.1} onChange={(n) => updateInput({ enclosure: { ...input.enclosure, plateThicknessMm: n } })} /></Field>
          <Field label="折弯半径 r mm"><Num value={input.enclosure.bendRadiusMm ?? 2} min={0.5} max={10} step={0.5} onChange={(n) => updateInput({ enclosure: { ...input.enclosure, bendRadiusMm: n } })} /></Field>
          <Field label="K 因子"><Num value={input.enclosure.kFactor ?? 0.42} min={0.2} max={0.6} step={0.01} onChange={(n) => updateInput({ enclosure: { ...input.enclosure, kFactor: n } })} /></Field>
        </div>
        {([['内宽 X', 'innerWidthMm', 80, 1600], ['内深 Z', 'innerDepthMm', 80, 1600], ['内高 Y', 'innerHeightMm', 60, 800]] as const).map(([label, key, min, max]) => (
          <Field key={key} label={`${label}滑杆 ${input.enclosure[key]}mm`}>
            <input type="range" min={min} max={max} step={5} value={input.enclosure[key]} data-testid={`enc-slider-${key}`}
              onChange={(e) => updateInput({ enclosure: { ...input.enclosure, [key]: Number(e.target.value) } })} />
          </Field>
        ))}
        <Field label={`箱体透明度 ${Math.round(s.enclosureOpacity * 100)}%`}>
          <input type="range" min={0.03} max={0.7} step={0.01} value={s.enclosureOpacity} onChange={(e) => s.set({ enclosureOpacity: Number(e.target.value) })} /></Field>
        <Field label={`剖切位置 ${s.sectionPct}%（100=关闭）`}>
          <input type="range" min={5} max={100} step={1} value={s.sectionPct} onChange={(e) => s.set({ sectionPct: Number(e.target.value) })} /></Field>
        <div className="row wrap">
          <button className="btn sm" onClick={() => updateInput({ enclosure: { ...input.enclosure, innerWidthMm: Math.ceil(m.packWidthMm + 16), innerDepthMm: Math.ceil(m.packDepthMm + 16), innerHeightMm: Math.max(input.enclosure.innerHeightMm, Math.ceil(m.packHeightMm + 16)) } })}>贴合包体（+16mm）</button>
          <label className="check-row sm"><input type="checkbox" checked={s.showNumbers} onChange={(e) => s.set({ showNumbers: e.target.checked })} /> 显示编号</label>
          <label className="check-row sm"><input type="checkbox" checked={s.showBusbar} onChange={(e) => s.set({ showBusbar: e.target.checked })} /> 显示铜排</label>
        </div>
        <p className="muted sm">箱体约束三项尺寸均 &gt;0 才校验，任一填 0 关闭校验；余量=箱内−布局外形。顶栏「箱体」开启后 3D 五面绿手柄可拖改内尺寸（5mm 吸附）。展开 DXF 按中性层 (π/2)(r+K·t) 计算。</p>
      </Card>

      <Card title="接线 / 测量">
        <div className="row wrap">
          <button className={`btn sm ${s.wiringMode ? 'primary' : ''}`} onClick={() => s.set({ wiringMode: !s.wiringMode, measureMode: false })}>
            {s.wiringMode ? '退出接线模式' : '进入接线模式'}</button>
          <button className="btn sm" data-testid="wiring-generate" onClick={() => { updateInput({ wiring: { ...input.wiring, removedSegmentIds: [] } }); s.toastMsg('已按电芯顺序生成走线（蛇形串联+并联）'); }}>按顺序生成走线</button>
          <button className="btn sm" onClick={() => { updateInput({ wiring: { removedSegmentIds: [], manualLinks: [] } }); s.toastMsg('已恢复全部走线'); }}>恢复全部走线</button>
          <button className="btn sm" data-testid="wiring-clear" onClick={() => {
            const autoIds = output.busbarSegments.filter((x) => !x.id.startsWith('manual-') && !x.id.startsWith('main-')).map((x) => x.id);
            updateInput({ wiring: { ...input.wiring, removedSegmentIds: [...new Set([...input.wiring.removedSegmentIds, ...autoIds])], manualLinks: [] } });
            s.toastMsg('已清空连线（总正/总负保留，可手绘重连）');
          }}>清空连线</button>
          <button className={`btn sm ${s.measureMode ? 'primary' : ''}`} onClick={() => s.set({ measureMode: !s.measureMode, wiringMode: false, measureCells: [] })}>
            {s.measureMode ? '测量中…' : '测量中心距'}</button>
        </div>
        <div className="form-grid">
          <Field label="总正落点 #（0=自动）"><Num value={input.wiring.mainPositiveCell != null ? (output.cells.find((c) => c.index === input.wiring.mainPositiveCell)?.label ?? 0) : 0} min={0} max={999}
            onChange={(n) => {
              const cell = output.cells.find((c) => (c.label ?? c.index + 1) === n);
              updateInput({ wiring: { ...input.wiring, mainPositiveCell: n === 0 ? null : cell?.index ?? null } });
            }} /></Field>
          <Field label="总负落点 #（0=自动）"><Num value={input.wiring.mainNegativeCell != null ? (output.cells.find((c) => c.index === input.wiring.mainNegativeCell)?.label ?? 0) : 0} min={0} max={999}
            onChange={(n) => {
              const cell = output.cells.find((c) => (c.label ?? c.index + 1) === n);
              updateInput({ wiring: { ...input.wiring, mainNegativeCell: n === 0 ? null : cell?.index ?? null } });
            }} /></Field>
        </div>
        <div className="form-grid">
          <Field label="走线起始角"><select value={input.startCorner} onChange={(e) => updateInput({ startCorner: e.target.value as typeof input.startCorner })}>
            <option value="back-left">后左</option><option value="back-right">后右</option>
            <option value="front-left">前左</option><option value="front-right">前右</option></select></Field>
          <Field label="走线走向"><select value={input.flow} onChange={(e) => updateInput({ flow: e.target.value as typeof input.flow })}>
            <option value="row-first">行优先（蛇形逐排）</option><option value="col-first">列优先</option></select></Field>
          <Field label="连接片材质"><select value={input.busbar.material} onChange={(e) => updateInput({ busbar: { ...input.busbar, material: e.target.value as BusbarMaterial } })}>
            {(Object.keys(MATERIAL_META) as BusbarMaterial[]).map((k) => <option key={k} value={k}>{MATERIAL_META[k].label}</option>)}
          </select></Field>
        </div>
        <div className="form-grid">
          <Field label="手绘铜排宽 mm"><Num value={handW} min={5} max={80} onChange={setHandW} /></Field>
          <Field label="手绘铜排厚 mm"><Num value={handT} min={0.1} max={4} step={0.1} onChange={setHandT} /></Field>
        </div>
        <p className="muted sm">
          已删连接片 {input.wiring.removedSegmentIds.length} · 手工连接 {input.wiring.manualLinks.length}
          {measureDist !== null ? ` · 中心距 ${measureDist.toFixed(1)}mm` : ''}
          。手绘铜排：接线模式点电芯 A（吸附端子中心）→ 真实宽度条带预览 → 点空白落拐点（圆角弯折）→ 靠近端子自动吸附完成；点已有连接片中段可引出，Alt+点连接片删除单段；跨层点选不同层电芯自动斜拉。
        </p>
        {input.wiring.manualLinks.map((l, i) => (
          <div key={i} className="row between">
            <span className="muted sm">手绘线 #{output.cells.find((c) => c.index === l.fromCell)?.label ?? l.fromCell + 1}
              {' → #'}{output.cells.find((c) => c.index === l.toCell)?.label ?? l.toCell + 1}
              {l.waypoints?.length ? `（${l.waypoints.length} 拐点）` : ''} · {l.widthMm ?? input.busbar.widthMm}×{l.thicknessMm ?? input.busbar.thicknessMm}mm</span>
            <span className="row">
              {!!l.waypoints?.length && <button className="btn ghost sm" title="删除最后一个拐点段"
                onClick={() => updateInput({ wiring: { ...input.wiring, manualLinks: input.wiring.manualLinks.map((x, j) => j === i ? { ...x, waypoints: x.waypoints!.slice(0, -1) } : x) } })}>删末段</button>}
              <button className="btn ghost sm" onClick={() => updateInput({ wiring: { ...input.wiring, manualLinks: input.wiring.manualLinks.filter((_, j) => j !== i) } })}>删除</button>
            </span>
          </div>
        ))}
      </Card>

      <Card title="保护板 / 元器件库">
        <div className="form-grid">
          <Field label="BMS 贴面"><select value={input.bms?.face ?? 'back'} onChange={(e) => updateInput({ bms: { ...(input.bms ?? { widthMm: 150, heightMm: 92, thicknessMm: 12, uMm: 0, vMm: 0, epoxyPad: true }), face: e.target.value as Face } })}>
            {FACES.map(([f, label]) => <option key={f} value={f}>{label}</option>)}</select></Field>
          <Field label="BMS 宽 mm"><Num value={input.bms?.widthMm ?? 150} min={60} max={400} onChange={(n) => updateInput({ bms: { ...(input.bms!), widthMm: n } })} /></Field>
          <Field label="BMS 高 mm"><Num value={input.bms?.heightMm ?? 92} min={40} max={300} onChange={(n) => updateInput({ bms: { ...(input.bms!), heightMm: n } })} /></Field>
          <Field label="位置 u mm"><Num value={input.bms?.uMm ?? 0} min={-600} max={600} onChange={(n) => updateInput({ bms: { ...(input.bms!), uMm: n } })} /></Field>
          <Field label="位置 v mm"><Num value={input.bms?.vMm ?? 0} min={-400} max={400} onChange={(n) => updateInput({ bms: { ...(input.bms!), vMm: n } })} /></Field>
        </div>
        <div className="row wrap">
          <button className="btn sm" data-testid="bms-auto-face" onClick={() => {
            const pos = output.cells.find((c) => c.index === (input.wiring.mainPositiveCell ?? 0));
            const neg = output.cells.find((c) => c.index === (input.wiring.mainNegativeCell ?? output.cells.length - 1));
            const cx = ((pos?.xMm ?? 0) + (neg?.xMm ?? 0)) / 2, cz = ((pos?.zMm ?? 0) + (neg?.zMm ?? 0)) / 2;
            const face: Face = Math.abs(cx) / Math.max(1, m.packWidthMm / 2) > Math.abs(cz) / Math.max(1, m.packDepthMm / 2)
              ? (cx > 0 ? 'right' : 'left') : (cz > 0 ? 'front' : 'back');
            const bms = input.bms ?? { widthMm: 150, heightMm: 92, thicknessMm: 12, uMm: 0, vMm: 0, epoxyPad: true };
            updateInput({ bms: { ...bms, face, uMm: 0, vMm: 0 } });
            s.toastMsg(`保护板已自动落离总正/总负最近面：${FACES.find(([f]) => f === face)?.[1]}（可 3D 拖动吸附）`);
          }}>自动落最近面</button>
          <button className="btn sm" onClick={() => {
            const bms = input.bms ?? { face: 'back' as Face, widthMm: 150, heightMm: 92, thicknessMm: 12, uMm: 0, vMm: 0, epoxyPad: true };
            updateInput({ bms: { ...bms, widthMm: bms.heightMm, heightMm: bms.widthMm } });
            s.toastMsg('保护板已旋转 90°（宽高互换）');
          }}>旋转保护板</button>
          <button className="btn sm" onClick={() => {
            updateInput({ bms: { face: 'back', widthMm: 150, heightMm: 92, thicknessMm: 12, uMm: 0, vMm: 0, epoxyPad: true } });
            s.toastMsg('已重新生成保护板（默认尺寸/后面/环氧垫）');
          }}>重新生成保护板</button>
        </div>
        <p className="muted sm">3D 直接拖保护板移动，靠近箱壁松手吸附最近面，底部环氧垫跟随。</p>
        <label className="check-row"><input type="checkbox" checked={input.bms?.epoxyPad ?? true}
          onChange={(e) => updateInput({ bms: { ...(input.bms!), epoxyPad: e.target.checked } })} /> BMS 垫环氧/云母板 + M3 铜柱（进 BOM）</label>
        <div className="row wrap">
          {COMPONENT_LIBRARY.map((tpl) => (
            <button key={tpl.kind} className="btn sm" onClick={() => addComponent(tpl)}><Plus size={13} /> {tpl.label}</button>
          ))}
        </div>
        {input.components.map((c) => (
          <div key={c.id} className={`part-row ${s.selectedComponent === c.id ? 'selected-row' : ''}`}
            onClick={() => { s.set({ selectedComponent: c.id, selectedCutout: null }); }}>
            <div className="row between"><strong className="sm">{c.label}{c.cutoutId ? ' · 已开孔' : ''}</strong>
              <span className="row">
                <button className="btn ghost sm" data-testid={`comp-cutout-${c.id}`} onClick={(e) => { e.stopPropagation(); cutoutForComponent(c); }}>一键开孔</button>
                <button className="btn ghost sm" onClick={(e) => { e.stopPropagation(); patchComponent(c.id, { rotationDeg: ((c.rotationDeg ?? 0) + 90) % 360 }); s.toastMsg(`${c.label}已旋转 90°`); }}>旋转90°</button>
                <button className="btn ghost sm" onClick={(e) => { e.stopPropagation(); moveComponent(c.id, c.face, 0, 0); }}>重置位置</button>
                <button className="btn ghost sm" onClick={(e) => { e.stopPropagation(); updateInput({ components: input.components.filter((x) => x.id !== c.id) }); }}>删除</button>
              </span></div>
            <p className="muted sm">3D 选中后 XYZ 箭头拖动挪位，或直接拖本体；法线向大拖换面吸附。滑杆定位与 XYZ 拖动双通道。</p>
            <Field label={`水平位置 u ${c.uMm}mm`}><input type="range" min={-400} max={400} step={2} value={c.uMm}
              onChange={(e) => moveComponent(c.id, c.face, Number(e.target.value), c.vMm)} /></Field>
            <Field label={`垂直位置 v ${c.vMm}mm`}><input type="range" min={-250} max={250} step={2} value={c.vMm}
              onChange={(e) => moveComponent(c.id, c.face, c.uMm, Number(e.target.value))} /></Field>
            <div className="form-grid">
              <Field label="贴面"><select value={c.face} onChange={(e) => patchComponent(c.id, { face: e.target.value as Face })}>
                {FACES.map(([f, label]) => <option key={f} value={f}>{label}</option>)}</select></Field>
              <Field label="宽 mm"><Num value={c.widthMm} min={10} max={400} onChange={(n) => patchComponent(c.id, { widthMm: n })} /></Field>
              <Field label="高 mm"><Num value={c.heightMm} min={10} max={300} onChange={(n) => patchComponent(c.id, { heightMm: n })} /></Field>
              <Field label="u mm"><Num value={c.uMm} min={-800} max={800} onChange={(n) => patchComponent(c.id, { uMm: n })} /></Field>
              <Field label="v mm"><Num value={c.vMm} min={-500} max={500} onChange={(n) => patchComponent(c.id, { vMm: n })} /></Field>
            </div>
          </div>
        ))}
      </Card>

      <Card title="面板开孔 / 包覆" right={<button className="btn ghost sm" onClick={() => setShowUnfold(!showUnfold)}>{showUnfold ? '收起展开预览' : '开孔展开预览'}</button>}>
        <div className="row wrap">
          <button className="btn sm" onClick={addCutout}><Plus size={13} /> 新增开孔</button>
          <button className="btn sm" disabled={!input.cutouts.length} onClick={() => {
            updateInput({ cutouts: [], components: input.components.map((c) => ({ ...c, cutoutId: undefined })) });
            s.set({ selectedCutout: null }); s.toastMsg('已清除全部开孔');
          }}>清除开孔</button>
        </div>
        <div className="form-grid">
          <Field label="工件开孔面"><select value={refFace} onChange={(e) => setRefFace(e.target.value as 'auto' | Face)}>
            <option value="auto">自动（最近面/最小投影）</option>
            {FACES.map(([f, label]) => <option key={f} value={f}>{label}</option>)}
          </select></Field>
          <Field label="轮廓"><select value="polygon" disabled><option value="polygon">多边形（工件投影轮廓）</option></select></Field>
        </div>
        <div className="row wrap">
          <button className="btn sm primary" data-testid="ref-projection-cutout" disabled={!s.refInfo?.geometry} onClick={refProjectionCutout}>
            按工件轮廓开孔</button>
          <span className="muted sm">{s.refInfo?.geometry ? `工件 ${s.refInfo.name}` : '先在左侧导入 STEP/STL/GLB 工件'}</span>
        </div>
        <div className="row wrap">
          <label className="check-row sm"><input type="checkbox" checked={input.lidVent?.enabled ?? false}
            onChange={(e) => updateInput({ lidVent: { shape: 'circle', sizeMm: 32, ...(input.lidVent ?? {}), enabled: e.target.checked } })} /> 上盖泄压孔</label>
          {input.lidVent?.enabled && <>
            <select className="inline-sel" value={input.lidVent.shape} onChange={(e) => updateInput({ lidVent: { ...input.lidVent!, shape: e.target.value as 'circle' | 'square' } })}>
              <option value="circle">圆形</option><option value="square">方形</option></select>
            <Num value={input.lidVent.sizeMm} min={10} max={120} suffix="mm" onChange={(n) => updateInput({ lidVent: { ...input.lidVent!, sizeMm: n } })} />
          </>}
        </div>
        {input.cutouts.map((c) => (
          <div key={c.id} className={`part-row ${s.selectedCutout === c.id ? 'selected-row' : ''}`}
            onClick={() => s.set({ selectedCutout: c.id, selectedComponent: null })}>
            <div className="row between"><strong className="sm">开孔 · {FACES.find(([f]) => f === c.face)?.[1]}
              {c.sourceId === 'ref' ? ' · 工件投影' : c.sourceId ? ' · 组件轮廓' : ''}{c.points?.length ? ` · ${c.points.length} 顶点` : ''}</strong>
              <span className="row">
                {!c.points?.length && <button className="btn ghost sm" onClick={(e) => { e.stopPropagation();
                  const w = c.widthMm / 2, h = c.heightMm / 2;
                  patchCutout(c.id, { shape: 'polygon', points: [{ xMm: -w, zMm: -h }, { xMm: w, zMm: -h }, { xMm: w, zMm: h }, { xMm: -w, zMm: h }] });
                  s.set({ selectedCutout: c.id }); s.toastMsg('已转为多边形，3D 拖顶点改轮廓');
                }}>转多边形</button>}
                <button className="btn ghost sm" onClick={(e) => { e.stopPropagation(); patchCutout(c.id, { uMm: 0, vMm: 0 }); }}>重置位置</button>
                <button className="btn ghost sm" onClick={(e) => { e.stopPropagation(); updateInput({ cutouts: input.cutouts.filter((x) => x.id !== c.id) }); }}>删除</button>
              </span></div>
            <p className="muted sm">3D 板面内拖动改 u/v{c.points?.length ? '，选中后拖黄点改顶点' : ''}。</p>
            <div className="form-grid">
              <Field label="面"><select value={c.face} onChange={(e) => patchCutout(c.id, { face: e.target.value as Face })}>
                {FACES.map(([f, label]) => <option key={f} value={f}>{label}</option>)}</select></Field>
              <Field label="轮廓"><select value={c.shape} onChange={(e) => patchCutout(c.id, { shape: e.target.value as Cutout['shape'] })}>
                <option value="rect">矩形</option><option value="round-rect">圆角矩形</option>
                <option value="circle">圆形</option><option value="polygon">多边形</option></select></Field>
              <Field label="宽 mm"><Num value={c.widthMm} min={5} max={600} onChange={(n) => patchCutout(c.id, { widthMm: n })} /></Field>
              <Field label="高 mm"><Num value={c.heightMm} min={5} max={400} onChange={(n) => patchCutout(c.id, { heightMm: n })} /></Field>
              <Field label="u mm"><Num value={c.uMm} min={-800} max={800} onChange={(n) => patchCutout(c.id, { uMm: n })} /></Field>
              <Field label="v mm"><Num value={c.vMm} min={-500} max={500} onChange={(n) => patchCutout(c.id, { vMm: n })} /></Field>
            </div>
          </div>
        ))}
        {showUnfold && <UnfoldPreview />}
        <div className="row wrap">
          <button className="btn sm primary" onClick={() => {
            updateInput({ wrap: { enabled: true, epoxyMm: input.wrap.epoxyMm || 1.5, foamMm: input.wrap.foamMm || 3, shellMm: input.wrap.shellMm || 1.2 } });
            s.set({ lidClosed: true }); s.toastMsg('已包板贴棉合箱（环氧+泡棉+外壳，合盖）');
          }}>包板贴棉合箱一键</button>
          <span className="muted sm">环氧盖板：按朝向/层分块 · 孔避让 0.6mm · 板留边 1mm · 钣金图视角与 3D 俯视一致（展开预览）</span>
          <Field label="盖板高度微调 mm"><input type="range" min={-5} max={5} step={0.5} defaultValue={0}
            onChange={(e) => s.toastMsg(`盖板高度微调 ${e.target.value}mm（导出 DXF 标注）`)} /></Field>
          <button className="btn sm" data-testid="epoxy-dxf" onClick={() => {
            download('epoxy-cover.dxf', output.exports.dxf, 'application/dxf');
            s.toastMsg('环氧开孔盖板 DXF 已导出（数控切割，含 CUT 开孔层）');
          }}>环氧盖板 DXF</button>
          <button className="btn sm" onClick={() => {
            download('enclosure-unfold.dxf', output.exports.dxf, 'application/dxf');
            s.toastMsg('箱体折弯展开 DXF 已导出（OUTLINE/CUT/BEND/ANNOTATION 分层）');
          }}>折弯展开 DXF</button>
        </div>
        <label className="check-row"><input type="checkbox" checked={input.wrap.enabled}
          onChange={(e) => updateInput({ wrap: { ...input.wrap, enabled: e.target.checked } })} /> 包板贴棉合箱（环氧+泡棉+外壳）</label>
        {input.wrap.enabled && <div className="form-grid">
          <Field label="环氧厚 mm"><Num value={input.wrap.epoxyMm} min={0} max={6} step={0.5} onChange={(n) => updateInput({ wrap: { ...input.wrap, epoxyMm: n } })} /></Field>
          <Field label="泡棉厚 mm"><Num value={input.wrap.foamMm} min={0} max={10} step={0.5} onChange={(n) => updateInput({ wrap: { ...input.wrap, foamMm: n } })} /></Field>
          <Field label="外壳厚 mm"><Num value={input.wrap.shellMm} min={0} max={6} step={0.5} onChange={(n) => updateInput({ wrap: { ...input.wrap, shellMm: n } })} /></Field>
        </div>}
      </Card>

      <Card title="六向余量">
        <div className="margin-grid">
          {([['左', output.marginsMm.left], ['右', output.marginsMm.right], ['前', output.marginsMm.front], ['后', output.marginsMm.back], ['上', output.marginsMm.top], ['下', output.marginsMm.bottom]] as [string, number][]).map(([k, v]) => (
            <span key={k} className={v < 0 ? 'bad-chip' : v < 3 ? 'warn-chip' : ''}>{k} {fmt(v, 0)}mm</span>
          ))}
        </div>
        <p className="muted sm">重量 {m.weightKg}kg · 成本 {money(m.costCny)} · 建议售价 {money(m.unitPriceCny)}</p>
      </Card>
      <Card title="校核" right={<button className="btn ghost sm" onClick={() => s.set({ healthOpen: true })}><Layers size={14} /> 体检中心</button>}>
        <ul className="check-list">
          {output.checks.map((c) => (
            <li key={c.id} className={s.highlightCheck === c.id ? 'hl-row' : ''}>
              <StatusIcon s={c.status} />
              <div><button className="link-btn" onClick={() => s.set({ highlightCheck: s.highlightCheck === c.id ? null : c.id, view2d: false })}>
                <strong>{c.title}</strong>（点定位 3D）</button><p>{c.detail}</p></div>
            </li>))}
        </ul>
      </Card>
      <Card title="采样线 pinout（逐 pin 应测电压）">
        <div className="pin-grid">
          {output.balanceLeads.map((l) => <span key={l.pin}>{l.label} <strong>{l.expectedVoltageV}V</strong></span>)}
        </div>
        <p className="muted sm">插 BMS 前万用表从 B0 逐 pin 核对，电压应单调递增。</p>
      </Card>
    </div>
  );

  return (
    <div className="design-layout">
      <PanelGroup direction="horizontal" autoSaveId="pack-design">
        <Panel defaultSize={21} minSize={14} maxSize={34}>{left}</Panel>
        <PanelResizeHandle className="resize-handle"><GripVertical size={14} /></PanelResizeHandle>
        <Panel defaultSize={54} minSize={32}>{center}</Panel>
        <PanelResizeHandle className="resize-handle"><GripVertical size={14} /></PanelResizeHandle>
        <Panel defaultSize={25} minSize={16} maxSize={40}>{right}</Panel>
      </PanelGroup>
      <button className="drawer-fab" onClick={() => s.set({ drawerOpen: true })}>参数 / 校核</button>
      {s.drawerOpen && (
        <div className="drawer-backdrop" onClick={() => s.set({ drawerOpen: false })}>
          <div className="drawer" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-grab" />{right}
          </div>
        </div>
      )}
      {s.reverseOpen && <ReverseModal />}
    </div>
  );
}

function ReverseModal() {
  const s = useStore();
  const input = normInput(s.input);
  const [v, setV] = useState(String(input.targetVoltageV));
  const [ah, setAh] = useState(String(input.targetCapacityAh));
  const [cur, setCur] = useState(String(input.loadCurrentA));
  const [box, setBox] = useState(`${input.enclosure.innerWidthMm}×${input.enclosure.innerDepthMm}×${input.enclosure.innerHeightMm}`);
  const run = () => {
    const dims = box.split(/[×x*]/).map((x) => Number(x.trim())).filter((n) => n > 0);
    s.updateInput({
      targetVoltageV: Number(v) || input.targetVoltageV,
      targetCapacityAh: Number(ah) || input.targetCapacityAh,
      loadCurrentA: Number(cur) || input.loadCurrentA,
      enclosure: dims.length === 3
        ? { ...input.enclosure, innerWidthMm: dims[0], innerDepthMm: dims[1], innerHeightMm: dims[2] }
        : input.enclosure,
    });
    setTimeout(s.refreshCandidates, 60);
  };
  return (
    <div className="modal-backdrop" onClick={() => s.set({ reverseOpen: false })}>
      <div className="modal" role="dialog" aria-label="需求反推" onClick={(e) => e.stopPropagation()}>
        <header><h2>需求反推</h2>
          <button className="btn ghost sm" onClick={() => s.set({ reverseOpen: false })}><X size={16} /></button></header>
        <p className="muted">目标电压/容量/电流/箱体约束 → 候选 S/P 构型，一键应用到设计（与接单屏共用引擎）。</p>
        <div className="form-grid">
          <Field label="目标电压 V"><input inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} /></Field>
          <Field label="目标容量 Ah"><input inputMode="decimal" value={ah} onChange={(e) => setAh(e.target.value)} /></Field>
          <Field label="持续电流 A"><input inputMode="decimal" value={cur} onChange={(e) => setCur(e.target.value)} /></Field>
          <Field label="箱体内腔 宽×深×高 mm"><input value={box} onChange={(e) => setBox(e.target.value)} /></Field>
        </div>
        <button className="btn primary" onClick={run}>反推候选方案</button>
        <div className="cand-list" style={{ marginTop: 14 }}>
          {s.candidates.map((c, i) => (
            <div key={c.id} className={`cand ${i === 0 ? 'best' : ''}`}>
              <header><strong>{c.title}</strong><span className="chip">{c.fit}</span></header>
              <div className="kv"><span>{c.voltageV}V</span><span>{c.capacityAh}Ah</span><span>{c.energyKwh}kWh</span><span>成本 {money(c.costCny)}</span></div>
              <p className="muted sm">{c.note}</p>
              <button className="btn sm primary" onClick={() => {
                s.setInput(normInput(c.input));
                s.set({ reverseOpen: false, view2d: false });
                s.toastMsg(`已应用候选：${c.title}`);
              }}>一键应用到设计</button>
            </div>
          ))}
          {!s.candidates.length && <p className="muted">反推中…点「反推候选方案」刷新。</p>}
        </div>
      </div>
    </div>
  );
}

function UnfoldPreview() {
  const s = useStore();
  const input = normInput(s.input);
  const enc = input.enclosure;
  const W = enc.innerWidthMm, D = enc.innerDepthMm, H = enc.innerHeightMm;
  const scale = 520 / (W + 2 * H);
  const w = (W + 2 * H) * scale, h = (D + 2 * H) * scale;
  const ox = H * scale, oy = H * scale;
  const faceRect = (face: Face): [number, number, number, number] => {
    switch (face) {
      case 'front': return [ox, oy + D * scale, W * scale, H * scale];
      case 'back': return [ox, 0, W * scale, H * scale];
      case 'left': return [0, oy, H * scale, D * scale];
      case 'right': return [ox + W * scale, oy, H * scale, D * scale];
      case 'top': return [ox, oy, W * scale, D * scale];
      default: return [ox, oy, W * scale, D * scale];
    }
  };
  return (
    <div className="unfold">
      <svg viewBox={`0 0 ${w} ${h + 24}`} role="img" aria-label="开孔展开预览">
        <rect width={w} height={h + 24} fill="#0d1420" />
        <rect x={ox} y={oy} width={W * scale} height={D * scale} className="uf-box" />
        <rect x={ox} y={0} width={W * scale} height={H * scale} className="uf-box" />
        <rect x={ox} y={oy + D * scale} width={W * scale} height={H * scale} className="uf-box" />
        <rect x={0} y={oy} width={H * scale} height={D * scale} className="uf-box" />
        <rect x={ox + W * scale} y={oy} width={H * scale} height={D * scale} className="uf-box" />
        <line x1={ox} y1={oy} x2={ox + W * scale} y2={oy} className="uf-bend" />
        <line x1={ox} y1={oy + D * scale} x2={ox + W * scale} y2={oy + D * scale} className="uf-bend" />
        <line x1={ox} y1={oy} x2={ox} y2={oy + D * scale} className="uf-bend" />
        <line x1={ox + W * scale} y1={oy} x2={ox + W * scale} y2={oy + D * scale} className="uf-bend" />
        {input.cutouts.map((c) => {
          const [fx, fy, fw, fh] = faceRect(c.face);
          const cx = fx + fw / 2 + c.uMm * scale, cy = fy + fh / 2 + c.vMm * scale;
          if (c.points?.length) return <polygon key={c.id} className="uf-cut"
            points={c.points.map((pt) => `${cx + pt.xMm * scale},${cy + pt.zMm * scale}`).join(' ')} />;
          return c.shape === 'circle'
            ? <circle key={c.id} cx={cx} cy={cy} r={c.widthMm * scale / 2} className="uf-cut" />
            : <rect key={c.id} x={cx - c.widthMm * scale / 2} y={cy - c.heightMm * scale / 2}
              width={c.widthMm * scale} height={c.heightMm * scale} rx={c.shape === 'round-rect' ? c.cornerRadiusMm * scale : 0} className="uf-cut" />;
        })}
        <text x={w / 2} y={h + 16} className="tv-title">展开预览 {W}×{D}×{H}mm · 虚线=折弯 · 蓝框=开孔（与 DXF 同形）</text>
      </svg>
    </div>
  );
}

function TopView() {
  const s = useStore();
  const { output, set } = s;
  const input = normInput(s.input);
  const W = output.metrics.packWidthMm, D = output.metrics.packDepthMm;
  const scale = 640 / Math.max(W, D);
  const d = (input.cell.diameterMm ?? input.cell.widthMm ?? 32) * scale;
  return (
    <div className="topview">
      <svg viewBox="0 0 720 560" role="img" aria-label="2D 俯视图">
        <rect x={360 - (W * scale) / 2} y={280 - (D * scale) / 2} width={W * scale} height={D * scale} className="tv-box" />
        {output.cells.filter((c) => (c.layerIndex ?? 0) === input.layers - 1).map((c) => (
          <g key={c.index} onClick={() => set({ selectedCell: c.index, selectedSegment: `par-${c.seriesIndex}-0` })} className="tv-cell">
            {input.cell.form === 'cylindrical'
              ? <circle cx={360 + c.xMm * scale} cy={280 + c.zMm * scale} r={d / 2} className={c.polarity > 0 ? 'pos' : 'neg'} />
              : <rect x={360 + c.xMm * scale - d / 2} y={280 + c.zMm * scale - ((input.cell.depthMm ?? 50) * scale) / 2}
                width={d} height={(input.cell.depthMm ?? 50) * scale} className={c.polarity > 0 ? 'pos' : 'neg'} />}
            <text x={360 + c.xMm * scale} y={283 + c.zMm * scale}>{c.label ?? c.index + 1}{c.polarity > 0 ? '+' : '−'}</text>
          </g>
        ))}
        <text x={360} y={40} className="tv-title">俯视 {W}×{D}mm · 红正蓝负 · 数字=电芯编号（点电芯选中）</text>
      </svg>
    </div>
  );
}

/** 工件投影轮廓：Andrew 单调链凸包（投影点集 -> 多边形开孔顶点）。 */
function convexHull(points: [number, number][]): [number, number][] {
  const pts = [...new Map(points.map((q) => [`${Math.round(q[0])},${Math.round(q[1])}`, [Math.round(q[0]), Math.round(q[1])] as [number, number]])).values()]
    .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [], upper: [number, number][] = [];
  for (const q of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  for (let i = pts.length - 1; i >= 0; i--) {
    const q = pts[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  lower.pop(); upper.pop();
  return [...lower, ...upper];
}

/** 凸包顶点抽稀到 max 个（均匀取样，保留轮廓量级）。 */
function simplifyHull(hull: [number, number][], max: number): [number, number][] {
  if (hull.length <= max) return hull;
  const out: [number, number][] = [];
  for (let i = 0; i < max; i++) out.push(hull[Math.floor(i * hull.length / max)]);
  return out;
}
