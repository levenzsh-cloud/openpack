import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { MATERIAL_META, normInput, type DesignInput, type DesignOutput, type Face } from '../types';
import type { RefInfo } from '../importRef';
import type { ViewPreset } from '../store';
import { clampDelta, normalizeScreenDir, screenDeltaMm, screenStepCount, snapMm, type Vec2 } from '../dragMath';

const SERIES_COLORS = ['#7fa8c9', '#8fc1a9', '#c9a87f', '#b48fc1', '#c97f8a', '#7fc4c9', '#a9c97f', '#c9c47f'];
interface Props {
  input: DesignInput; output: DesignOutput; explode: number; shellColor: string; logoText: string;
  selectedSegment: string | null; onSelectSegment: (id: string) => void;
  selectedCell?: number | null; onSelectCell?: (i: number) => void;
  highlightCheck?: string | null;
  refInfo?: RefInfo | null; refVisible?: boolean; refRotate90?: boolean; refScale?: number;
  interactive?: boolean;
  onArrayDrag?: (axis: 'x' | 'z' | 'y', count: number) => void;
  onDragLabel?: (label: string | null) => void;
  viewPreset?: { name: ViewPreset; seq: number };
  showEnclosure?: boolean; enclosureOpacity?: number; enclosureEdit?: boolean;
  showLabels?: boolean; showNumbers?: boolean; showBusbar?: boolean;
  wiringMode?: boolean; measureMode?: boolean; measureCells?: number[];
  onMeasureCell?: (i: number) => void;
  selectedCells?: number[]; onBoxSelect?: (ids: number[]) => void; onToggleCellSelect?: (i: number) => void;
  sectionPct?: number; screenshotSeq?: number;
  onFaceDrag?: (dim: 'width' | 'depth' | 'height', valueMm: number) => void;
  onCornerDrag?: (cols: number, rows: number) => void;
  onDeleteSegment?: (id: string) => void;
  onManualLink?: (from: number, to: number) => void;
}

function textSprite(text: string, scale = 1, fg = '#ffd166'): THREE.Sprite {
  const canvas = document.createElement('canvas'); canvas.width = 320; canvas.height = 80;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgba(10,14,20,.82)'; ctx.beginPath(); ctx.roundRect(4, 10, 312, 60, 12); ctx.fill();
  ctx.fillStyle = fg; ctx.font = 'bold 34px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, 160, 42);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas), transparent: true, depthTest: false }));
  sp.scale.set(120 * scale, 30 * scale, 1);
  return sp;
}

export default function PackScene(props: Props) {
  const { input: rawInput, output, explode, shellColor, logoText, selectedSegment, selectedCell = null,
    highlightCheck = null, refInfo = null, refVisible = true, refRotate90 = false, refScale = 1,
    interactive = false, viewPreset, showEnclosure = true, enclosureOpacity = 0.16, enclosureEdit = false,
    showLabels = true, showNumbers = true, showBusbar = true, wiringMode = false, measureMode = false,
    measureCells = [], selectedCells = [], sectionPct = 100, screenshotSeq = 0 } = props;
  const input = normInput(rawInput);
  // effect 依赖用内容 key 而非对象引用：父组件每次渲染 normInput() 都是新对象，
  // 若依赖引用，拖拽中 setDragLabel 重渲染会重建场景、丢失 drag 状态（拖不动根因）。
  const inputKey = JSON.stringify(rawInput);
  const hostRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const groupsRef = useRef<Record<string, THREE.Group>>({});
  const shellMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const logoMatRef = useRef<THREE.MeshBasicMaterial | null>(null);
  const cb = useRef(props); cb.current = props;
  const cameraRef = useRef<{ pos: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const viewSeqRef = useRef(0);
  const shotSeqRef = useRef(0);
  const prevCellsRef = useRef<{ x: number; z: number }[] | null>(null);

  useEffect(() => {
    const host = hostRef.current; if (!host) return;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.localClippingEnabled = true;
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const W = output.metrics.packWidthMm, D = output.metrics.packDepthMm, H = output.metrics.packHeightMm;
    const span = Math.max(W, D, H, 200);
    const camera = new THREE.PerspectiveCamera(42, 1, 1, 8000);
    if (cameraRef.current) camera.position.copy(cameraRef.current.pos);
    else camera.position.set(span * 0.95, span * 0.85, span * 1.05);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(cameraRef.current?.target ?? new THREE.Vector3(0, H / 2, 0));
    controls.enableDamping = true;
    controls.minPolarAngle = 0;            // 360°：可转到正上方
    controls.maxPolarAngle = Math.PI;      // 360°：可转到底部看底面
    controls.addEventListener('change', () => { cameraRef.current = { pos: camera.position.clone(), target: controls.target.clone() }; });
    // 视图预设（等轴/前/后/顶/底/左/右/适配）
    if (viewPreset && viewPreset.seq !== viewSeqRef.current) {
      viewSeqRef.current = viewPreset.seq;
      const dist = span * 1.9, cy = H / 2;
      const pos: Record<ViewPreset, [number, number, number]> = {
        iso: [span * 0.95, span * 0.85, span * 1.05], fit: [span * 0.95, span * 0.85, span * 1.05],
        front: [0, cy, dist], back: [0, cy, -dist], right: [dist, cy, 0], left: [-dist, cy, 0],
        top: [0.01, dist, 0.01], bottom: [0.01, -dist, 0.01],
      };
      camera.position.set(...pos[viewPreset.name]);
      controls.target.set(0, cy, 0);
      cameraRef.current = { pos: camera.position.clone(), target: controls.target.clone() };
    }
    scene.add(new THREE.AmbientLight(0xffffff, 0.8));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6); sun.position.set(span, span * 1.4, span * 0.6); scene.add(sun);
    const fill = new THREE.DirectionalLight(0xbcd3ff, 0.55); fill.position.set(-span, -span * 0.4, -span); scene.add(fill);
    const grid = new THREE.GridHelper(span * 2.4, 24, 0x3a4356, 0x232a38); grid.position.y = -16; scene.add(grid);
    // 剖切面（sectionPct<100 时从前向后推进）
    const clipPlane = sectionPct < 100
      ? new THREE.Plane(new THREE.Vector3(0, 0, -1), (sectionPct / 100) * (D + 80) - D / 2)
      : null;
    const clip = <T extends THREE.Material>(m: T): T => { if (clipPlane) m.clippingPlanes = [clipPlane]; return m; };

    const root = new THREE.Group(); scene.add(root);
    const groups: Record<string, THREE.Group> = {};
    for (const name of ['bottom', 'cells', 'bracketTop', 'busbar', 'bms', 'lid', 'shell', 'arrows', 'ref', 'ghost', 'labels', 'parts']) {
      groups[name] = new THREE.Group(); root.add(groups[name]);
    }
    groupsRef.current = groups;
    const cellD = input.cell.diameterMm ?? input.cell.widthMm ?? 32;
    const cellDep = input.cell.form === 'prismatic' ? (input.cell.depthMm ?? 50) : cellD;
    const cellH = input.cell.heightMm;
    const topY = (input.layers - 1) * (cellH + 14) + cellH;

    // 电芯（多层/多包，yMm 为层底面）
    const cellGeo = input.cell.form === 'cylindrical'
      ? new THREE.CylinderGeometry(cellD / 2, cellD / 2, cellH, 20)
      : new THREE.BoxGeometry(cellD, cellH, cellDep);
    const inst = new THREE.InstancedMesh(cellGeo, clip(new THREE.MeshStandardMaterial({ roughness: 0.42, metalness: 0.25 })), Math.max(1, output.cells.length));
    const squareTerm = input.cell.terminalShape === 'square' || input.cell.form === 'prismatic';
    const capGeo = squareTerm
      ? new THREE.BoxGeometry(cellD * 0.42, 3, cellDep * 0.42)
      : new THREE.CylinderGeometry(cellD * 0.22, cellD * 0.22, 3, 14);
    const capInst = new THREE.InstancedMesh(capGeo, new THREE.MeshStandardMaterial({ roughness: 0.3, metalness: 0.8 }), Math.max(1, output.cells.length));
    const m4 = new THREE.Matrix4(); const col = new THREE.Color();
    const selSet = new Set(selectedCells);
    output.cells.forEach((c, i) => {
      m4.makeTranslation(c.xMm, c.yMm + cellH / 2, c.zMm); inst.setMatrixAt(i, m4);
      inst.setColorAt(i, col.set(selectedCell === c.index || selSet.has(c.index) ? '#ffd166'
        : measureCells.includes(c.index) ? '#ff8c42' : SERIES_COLORS[c.seriesIndex % SERIES_COLORS.length]));
      m4.makeTranslation(c.xMm, c.yMm + cellH + 1.5, c.zMm); capInst.setMatrixAt(i, m4);
      capInst.setColorAt(i, col.set(c.polarity > 0 ? '#d9534f' : '#4a6fd9'));
    });
    inst.count = output.cells.length; capInst.count = output.cells.length;
    groups.cells.add(inst, capInst);
    // 编号牌（顶层，限 300 颗防卡）
    if (showNumbers && interactive) {
      const topCells = output.cells.filter((c) => (c.layerIndex ?? 0) === input.layers - 1).slice(0, 300);
      for (const c of topCells) {
        const sp = textSprite(String(c.label ?? c.index + 1), 0.32, '#e6ebf2');
        sp.position.set(c.xMm, c.yMm + cellH + 16, c.zMm);
        groups.labels.add(sp);
      }
    }
    // 支架底板/顶框 + 层间隔板
    if (input.bracket.enabled) {
      const plateMat = clip(new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.8 }));
      const bottom = new THREE.Mesh(new THREE.BoxGeometry(W - 6, input.bracket.heightMm, D - 6), plateMat);
      bottom.position.y = -input.bracket.heightMm / 2; groups.bottom.add(bottom);
      const t = 10, bh = input.bracket.heightMm;
      const mkEdge = (w: number, d: number, x: number, z: number, y: number) => {
        const e = new THREE.Mesh(new THREE.BoxGeometry(w, bh, d), plateMat); e.position.set(x, y, z); groups.bracketTop.add(e);
      };
      mkEdge(W - 6, t, 0, -(D - 6) / 2 + t / 2, topY - bh / 2); mkEdge(W - 6, t, 0, (D - 6) / 2 - t / 2, topY - bh / 2);
      mkEdge(t, D - 6, -(W - 6) / 2 + t / 2, 0, topY - bh / 2); mkEdge(t, D - 6, (W - 6) / 2 - t / 2, 0, topY - bh / 2);
      for (let l = 1; l < input.layers; l++) {
        const sep = new THREE.Mesh(new THREE.BoxGeometry(W - 10, 3, D - 10),
          clip(new THREE.MeshStandardMaterial({ color: 0x8a6d3b, roughness: 0.7, transparent: true, opacity: 0.85 })));
        sep.position.y = l * (cellH + 14) - 7; groups.parts.add(sep);
      }
    }
    // 包覆三层（环氧/泡棉/外壳线框盒）
    if (input.wrap.enabled) {
      const layersDef: [number, number][] = [[input.wrap.epoxyMm, 0xd9a441], [input.wrap.foamMm, 0x9aa3ad], [input.wrap.shellMm, 0x5b7a99]];
      let acc = 0;
      for (const [th, color] of layersDef) {
        acc += th;
        const box = new THREE.LineSegments(
          new THREE.EdgesGeometry(new THREE.BoxGeometry(W - (input.marginMm + (input.wrap.epoxyMm + input.wrap.foamMm + input.wrap.shellMm) - acc) * 2 + 4, H, D - (input.marginMm + (input.wrap.epoxyMm + input.wrap.foamMm + input.wrap.shellMm) - acc) * 2 + 4)),
          new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.5 }));
        box.position.y = H / 2 - 6; groups.parts.add(box);
      }
    }

    // 汇流片：按引擎 segment 逐段渲染（跨行串联抬升 Z 型），接线模式可点删
    const meta = MATERIAL_META[input.busbar.material];
    const busbarMeshes: THREE.Mesh[] = [];
    const cellMap = new Map(output.cells.map((c) => [c.index, c]));
    if (showBusbar) {
      for (const seg of output.busbarSegments) {
        const a = cellMap.get(seg.fromCell), b = cellMap.get(seg.toCell);
        if (!a || !b) continue;
        const isMain = seg.kind === 'main-positive' || seg.kind === 'main-negative';
        if (isMain) {
          const t = new THREE.Mesh(new THREE.CylinderGeometry(9, 9, 16, 16),
            new THREE.MeshStandardMaterial({ color: seg.kind === 'main-positive' ? 0xd9534f : 0x4a6fd9, roughness: 0.35, metalness: 0.7 }));
          t.position.set(a.xMm, a.yMm + cellH + 12, a.zMm); t.userData.segmentId = seg.id;
          groups.busbar.add(t); busbarMeshes.push(t); continue;
        }
        const dx = b.xMm - a.xMm, dz = b.zMm - a.zMm, dy = b.yMm - a.yMm;
        const len = Math.max(10, Math.hypot(dx, dz));
        const raised = seg.kind === 'series' && Math.abs(dz) > 1 ? 26 : 0; // 跨行抬升
        const manual = seg.id.startsWith('manual-');
        const mat = clip(new THREE.MeshStandardMaterial({
          color: manual ? '#e8b13c' : meta.color, roughness: 0.38, metalness: 0.9,
          emissive: selectedSegment === seg.id ? 0x883311 : wiringMode ? 0x332200 : 0x000000,
        }));
        const strip = new THREE.Mesh(new THREE.BoxGeometry(len + cellD * 0.55, Math.max(1.2, input.busbar.thicknessMm * 2), input.busbar.widthMm), mat);
        strip.position.set((a.xMm + b.xMm) / 2, Math.max(a.yMm, b.yMm) + cellH + 4 + raised, (a.zMm + b.zMm) / 2);
        strip.rotation.y = -Math.atan2(dz, dx);
        if (Math.abs(dy) > 1) strip.rotation.z = Math.atan2(dy, len);
        strip.userData.segmentId = seg.id;
        groups.busbar.add(strip); busbarMeshes.push(strip);
        if (raised) { // Z 型立柱
          for (const c of [a, b]) {
            const post = new THREE.Mesh(new THREE.BoxGeometry(input.busbar.widthMm * 0.7, raised, 2), mat);
            post.position.set(c.xMm, c.yMm + cellH + 4 + raised / 2, c.zMm); groups.busbar.add(post);
          }
        }
      }
      // 采样线汇到 BMS + 主回路红黑线缆
      const bmsPos = facePoint(input.bms?.face ?? 'back', input.bms?.uMm ?? 0, input.bms?.vMm ?? 0, input, H);
      const leadPts: THREE.Vector3[] = [];
      output.balanceLeads.forEach((lead) => {
        const c = cellMap.get(lead.cellIndex); if (!c) return;
        leadPts.push(new THREE.Vector3(c.xMm, c.yMm + cellH + 6, c.zMm), bmsPos.clone());
      });
      groups.busbar.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(leadPts),
        new THREE.LineBasicMaterial({ color: highlightCheck === 'wir-1' ? 0xff4444 : 0xe8b13c, transparent: true, opacity: 0.5 })));
      for (const [segId, color] of [['main-positive', 0xd9534f], ['main-negative', 0x22262e]] as const) {
        const seg = output.busbarSegments.find((s) => s.id === segId);
        const c = seg ? cellMap.get(seg.fromCell) : undefined;
        if (!c) continue;
        const from = new THREE.Vector3(c.xMm, c.yMm + cellH + 18, c.zMm);
        const mid = from.clone().lerp(bmsPos, 0.5); mid.y += 46;
        const curve = new THREE.QuadraticBezierCurve3(from, mid, bmsPos.clone());
        const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 4.5, 8),
          new THREE.MeshStandardMaterial({ color, roughness: 0.55 }));
        groups.busbar.add(tube);
      }
    }

    // BMS（贴面位置可调）+ 环氧/云母垫 + 元器件 + 开孔轮廓
    {
      const bms = input.bms ?? { face: 'back' as Face, widthMm: 150, heightMm: 92, thicknessMm: 12, uMm: 0, vMm: 0, epoxyPad: true };
      const pos = facePoint(bms.face, bms.uMm, bms.vMm, input, H);
      const pcb = new THREE.Mesh(new THREE.BoxGeometry(bms.widthMm, bms.thicknessMm, bms.heightMm),
        clip(new THREE.MeshStandardMaterial({ color: 0x1d6b3c, roughness: 0.6 })));
      orientToFace(pcb, bms.face); pcb.position.copy(pos); groups.bms.add(pcb);
      if (bms.epoxyPad) {
        const pad = new THREE.Mesh(new THREE.BoxGeometry(bms.widthMm + 8, 2.5, bms.heightMm + 8),
          new THREE.MeshStandardMaterial({ color: 0xd9c9a3, roughness: 0.85 }));
        orientToFace(pad, bms.face);
        pad.position.copy(pos).add(faceNormal(bms.face).multiplyScalar(-(bms.thicknessMm / 2 + 2)));
        groups.bms.add(pad);
      }
      for (let i = 0; i < 6; i++) {
        const chip = new THREE.Mesh(new THREE.BoxGeometry(16 + (i % 3) * 7, 6, 13),
          new THREE.MeshStandardMaterial({ color: 0x181c22, roughness: 0.5 }));
        chip.position.copy(pos).add(new THREE.Vector3(-bms.widthMm / 2 + 22 + i * (bms.widthMm / 6), bms.thicknessMm / 2 + 3, (i % 2 ? 1 : -1) * bms.heightMm / 5));
        groups.bms.add(chip);
      }
    }
    for (const comp of input.components) {
      const pos = facePoint(comp.face, comp.uMm, comp.vMm, input, H);
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(comp.widthMm, comp.depthMm, comp.heightMm),
        clip(new THREE.MeshStandardMaterial({ color: 0x3b4a63, roughness: 0.5, metalness: 0.3 })));
      orientToFace(mesh, comp.face); mesh.position.copy(pos); mesh.userData.componentId = comp.id;
      groups.parts.add(mesh);
      const sp = textSprite(comp.label, 0.55, '#cfe3ff');
      sp.position.copy(pos).add(new THREE.Vector3(0, comp.heightMm / 2 + 22, 0)); groups.labels.add(sp);
    }
    for (const cut of input.cutouts) {
      const pos = facePoint(cut.face, cut.uMm, cut.vMm, input, H);
      const pts: THREE.Vector3[] = [];
      if (cut.shape === 'circle') {
        for (let i = 0; i <= 36; i++) pts.push(new THREE.Vector3(Math.cos(i / 36 * Math.PI * 2) * cut.widthMm / 2, 0, Math.sin(i / 36 * Math.PI * 2) * cut.heightMm / 2));
      } else if (cut.shape === 'polygon') {
        for (let i = 0; i <= 6; i++) pts.push(new THREE.Vector3(Math.cos(i * Math.PI / 3) * cut.widthMm / 2, 0, Math.sin(i * Math.PI / 3) * cut.heightMm / 2));
      } else {
        const w = cut.widthMm / 2, h = cut.heightMm / 2;
        pts.push(new THREE.Vector3(-w, 0, -h), new THREE.Vector3(w, 0, -h), new THREE.Vector3(w, 0, h), new THREE.Vector3(-w, 0, h), new THREE.Vector3(-w, 0, -h));
      }
      const loop = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: 0x4a90d9 }));
      orientToFace(loop as unknown as THREE.Mesh, cut.face);
      loop.position.copy(pos).add(faceNormal(cut.face).multiplyScalar(2));
      groups.parts.add(loop);
    }

    // 箱体约束盒 + 箱盖 + 泄压孔 + L/T 扩展仓 + LOGO
    const enc = input.enclosure;
    const shellMat = clip(new THREE.MeshStandardMaterial({
      color: highlightCheck === 'str-1' ? '#e05252' : shellColor, transparent: true,
      opacity: highlightCheck === 'str-1' ? 0.34 : enclosureOpacity, roughness: 0.25, metalness: 0.4,
      side: THREE.DoubleSide, depthWrite: false,
    }));
    shellMatRef.current = shellMat;
    const shell = new THREE.Mesh(new THREE.BoxGeometry(enc.innerWidthMm, enc.innerHeightMm, enc.innerDepthMm), shellMat);
    shell.position.y = enc.innerHeightMm / 2 - 8; shell.visible = showEnclosure; groups.shell.add(shell);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(shell.geometry),
      new THREE.LineBasicMaterial({ color: 0x8fa3bf, transparent: true, opacity: 0.75 }));
    edges.position.copy(shell.position); edges.visible = showEnclosure; groups.shell.add(edges);
    if (enc.shape !== 'rect' && (enc.extensionWidthMm ?? 0) > 0) {
      const ew = enc.extensionWidthMm, ed = enc.extensionDepthMm || enc.innerDepthMm * 0.55;
      const ext = new THREE.Mesh(new THREE.BoxGeometry(ew, enc.innerHeightMm, ed), shellMat);
      ext.position.set(enc.innerWidthMm / 2 + ew / 2, enc.innerHeightMm / 2 - 8,
        enc.shape === 'l-shape' ? -enc.innerDepthMm / 2 + ed / 2 : 0);
      ext.visible = showEnclosure; groups.shell.add(ext);
      const extEdges = new THREE.LineSegments(new THREE.EdgesGeometry(ext.geometry),
        new THREE.LineBasicMaterial({ color: 0x8fa3bf, transparent: true, opacity: 0.75 }));
      extEdges.position.copy(ext.position); extEdges.visible = showEnclosure; groups.shell.add(extEdges);
    }
    const lid = new THREE.Mesh(new THREE.BoxGeometry(enc.innerWidthMm + 8, 10, enc.innerDepthMm + 8),
      clip(new THREE.MeshStandardMaterial({ color: shellColor, transparent: true, opacity: 0.55, roughness: 0.4, metalness: 0.5 })));
    lid.position.y = enc.innerHeightMm + 2; lid.name = 'lidMesh'; lid.visible = showEnclosure; groups.lid.add(lid);
    if (input.lidVent?.enabled) {
      const vent = input.lidVent.shape === 'circle'
        ? new THREE.Mesh(new THREE.CylinderGeometry(input.lidVent.sizeMm / 2, input.lidVent.sizeMm / 2, 14, 24),
          new THREE.MeshStandardMaterial({ color: 0x11151c, roughness: 0.6 }))
        : new THREE.Mesh(new THREE.BoxGeometry(input.lidVent.sizeMm, 14, input.lidVent.sizeMm),
          new THREE.MeshStandardMaterial({ color: 0x11151c, roughness: 0.6 }));
      vent.position.y = enc.innerHeightMm + 2; groups.lid.add(vent);
    }
    const logoMat = new THREE.MeshBasicMaterial({ transparent: true });
    logoMatRef.current = logoMat;
    const logo = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(260, W * 0.6), 64), logoMat);
    logo.position.set(0, H * 0.45, enc.innerDepthMm / 2 + 2); groups.shell.add(logo);

    // 尺寸标注：三向尺寸线 + 文字牌
    if (showLabels && interactive) {
      const dimMat = new THREE.LineBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.85 });
      const dim = (a: THREE.Vector3, b: THREE.Vector3, text: string) => {
        groups.labels.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), dimMat));
        const sp = textSprite(text, 0.85);
        sp.position.copy(a.clone().lerp(b, 0.5)).add(new THREE.Vector3(0, 20, 0));
        groups.labels.add(sp);
      };
      const y0 = -26;
      dim(new THREE.Vector3(-enc.innerWidthMm / 2, y0, enc.innerDepthMm / 2 + 34), new THREE.Vector3(enc.innerWidthMm / 2, y0, enc.innerDepthMm / 2 + 34), `内宽 W ${Math.round(enc.innerWidthMm)}`);
      dim(new THREE.Vector3(enc.innerWidthMm / 2 + 44, y0, -enc.innerDepthMm / 2), new THREE.Vector3(enc.innerWidthMm / 2 + 44, y0, enc.innerDepthMm / 2), `内深 D ${Math.round(enc.innerDepthMm)}`);
      dim(new THREE.Vector3(enc.innerWidthMm / 2 + 44, 0, enc.innerDepthMm / 2 + 34), new THREE.Vector3(enc.innerWidthMm / 2 + 44, enc.innerHeightMm, enc.innerDepthMm / 2 + 34), `内高 H ${Math.round(enc.innerHeightMm)}`);
    }
    // 测量连线
    if (measureCells.length === 2) {
      const a = cellMap.get(measureCells[0]), b = cellMap.get(measureCells[1]);
      if (a && b) {
        const pa = new THREE.Vector3(a.xMm, a.yMm + cellH / 2, a.zMm), pb = new THREE.Vector3(b.xMm, b.yMm + cellH / 2, b.zMm);
        groups.labels.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([pa, pb]),
          new THREE.LineBasicMaterial({ color: 0xff8c42 })));
        const dist = pa.distanceTo(pb);
        const sp = textSprite(`中心距 ${dist.toFixed(1)}mm`, 0.9, '#ffb27a');
        sp.position.copy(pa.clone().lerp(pb, 0.5)).add(new THREE.Vector3(0, 34, 0));
        groups.labels.add(sp);
      }
    }

    // 参考件叠加（缩放可调）
    if (refInfo?.geometry && refVisible) {
      const g = refInfo.geometry;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(g.positions, 3));
      if (g.index) geo.setIndex(new THREE.BufferAttribute(g.index, 1));
      geo.computeVertexNormals();
      const refMesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
        color: 0x38bdf8, transparent: true, opacity: 0.28, roughness: 0.5, metalness: 0.1,
        side: THREE.DoubleSide, depthWrite: false,
      }));
      const holder = new THREE.Group();
      if (refInfo.kind !== 'GLB' && refInfo.kind !== 'GLTF') refMesh.rotation.x = -Math.PI / 2;
      holder.add(refMesh); holder.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(holder);
      const c = box.getCenter(new THREE.Vector3());
      holder.position.set(-c.x * refScale, -box.min.y * refScale, -c.z * refScale);
      holder.scale.setScalar(refScale);
      if (refRotate90) holder.rotation.y = Math.PI / 2;
      groups.ref.add(holder);
    }

    // 手柄：拖箭头（绿±X/蓝±Z/红+Y）+ 琥珀角点 + 箱体拖面（绿）
    // 每个手柄带不可见大命中代理（约 3-6 倍视觉尺寸），射线只测代理，
    // 且优先于电芯/箱体（点选逻辑在 pointerup，拖拽在 capture 阶段拦截）。
    const handleMeshes: THREE.Mesh[] = [];
    const proxyMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });
    type HandleMeta = {
      kind: 'arrow' | 'corner' | 'face'; axis?: 'x' | 'z' | 'y'; sign?: number;
      sx?: number; sz?: number; dim?: 'width' | 'depth' | 'height';
      dirWorld: THREE.Vector3; origin: THREE.Vector3; grp: THREE.Object3D;
      mats: THREE.MeshStandardMaterial[]; baseEmissive: number;
    };
    const addProxy = (geo: THREE.BufferGeometry, meta: HandleMeta, parent: THREE.Object3D, pos?: THREE.Vector3) => {
      const proxy = new THREE.Mesh(geo, proxyMat);
      if (pos) proxy.position.copy(pos);
      proxy.userData.handle = meta;
      parent.add(proxy); handleMeshes.push(proxy);
      return proxy;
    };
    const arrow = (dir: THREE.Vector3, origin: THREE.Vector3, color: number, axis: 'x' | 'z' | 'y', sign: number) => {
      const grp = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.4, emissive: color, emissiveIntensity: 0.3 });
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(5.5, 5.5, 62, 10), mat); shaft.position.y = 31;
      const head = new THREE.Mesh(new THREE.ConeGeometry(15, 34, 14), mat); head.position.y = 78;
      grp.add(shaft, head); grp.position.copy(origin);
      grp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
      const meta: HandleMeta = { kind: 'arrow', axis, sign, dirWorld: dir.clone().normalize(), origin: origin.clone(), grp, mats: [mat], baseEmissive: 0.3 };
      addProxy(new THREE.CylinderGeometry(30, 30, 130, 8), meta, grp, new THREE.Vector3(0, 48, 0));
      addProxy(new THREE.SphereGeometry(34, 10, 8), meta, grp, new THREE.Vector3(0, 82, 0));
      groups.arrows.add(grp);
    };
    if (interactive && !wiringMode && !measureMode) {
      arrow(new THREE.Vector3(1, 0, 0), new THREE.Vector3(W / 2 + 8, cellH / 2, 0), 0x3ecf6e, 'x', 1);
      arrow(new THREE.Vector3(-1, 0, 0), new THREE.Vector3(-W / 2 - 8, cellH / 2, 0), 0x3ecf6e, 'x', -1);
      arrow(new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, cellH / 2, D / 2 + 8), 0x4a90d9, 'z', 1);
      arrow(new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, cellH / 2, -D / 2 - 8), 0x4a90d9, 'z', -1);
      arrow(new THREE.Vector3(0, 1, 0), new THREE.Vector3(W / 2 + 8, topY + 8, D / 2 + 8), 0xe05252, 'y', 1);
      // 角点手柄（包顶四角琥珀方块）
      for (const sx of [1, -1]) for (const sz of [1, -1]) {
        const mat = new THREE.MeshStandardMaterial({ color: 0xf5b83d, roughness: 0.35, emissive: 0xf5b83d, emissiveIntensity: 0.35 });
        const corner = new THREE.Mesh(new THREE.BoxGeometry(22, 22, 22), mat);
        corner.position.set(sx * (W / 2 - 4), topY + 14, sz * (D / 2 - 4));
        groups.arrows.add(corner);
        addProxy(new THREE.BoxGeometry(64, 64, 64),
          { kind: 'corner', sx, sz, dirWorld: new THREE.Vector3(sx, 0, sz).normalize(), origin: corner.position.clone(), grp: corner, mats: [mat], baseEmissive: 0.35 },
          groups.arrows, corner.position.clone());
      }
      if (enclosureEdit && showEnclosure) {
        const faceHandle = (pos: THREE.Vector3, dim: 'width' | 'depth' | 'height', sign: number) => {
          const mat = new THREE.MeshStandardMaterial({ color: 0x3ecf6e, roughness: 0.3, emissive: 0x3ecf6e, emissiveIntensity: 0.45 });
          const h = new THREE.Mesh(new THREE.SphereGeometry(14, 16, 12), mat);
          h.position.copy(pos); groups.arrows.add(h);
          const dirWorld = dim === 'width' ? new THREE.Vector3(sign, 0, 0)
            : dim === 'depth' ? new THREE.Vector3(0, 0, sign) : new THREE.Vector3(0, 1, 0);
          addProxy(new THREE.SphereGeometry(38, 10, 8),
            { kind: 'face', dim, sign, dirWorld, origin: pos.clone(), grp: h, mats: [mat], baseEmissive: 0.45 },
            groups.arrows, pos.clone());
        };
        faceHandle(new THREE.Vector3(enc.innerWidthMm / 2, enc.innerHeightMm / 2, 0), 'width', 1);
        faceHandle(new THREE.Vector3(-enc.innerWidthMm / 2, enc.innerHeightMm / 2, 0), 'width', -1);
        faceHandle(new THREE.Vector3(0, enc.innerHeightMm / 2, enc.innerDepthMm / 2), 'depth', 1);
        faceHandle(new THREE.Vector3(0, enc.innerHeightMm / 2, -enc.innerDepthMm / 2), 'depth', -1);
        faceHandle(new THREE.Vector3(0, enc.innerHeightMm, 0), 'height', 1);
      }
    }

    // 交互：拖拽手柄 / 点选 / 接线 / 测量 / 框选
    const ray = new THREE.Raycaster(); const ptr = new THREE.Vector2(); let downAt = 0;
    const pitchX = cellD + input.cellGapMm;
    const pitchZ = input.arrangement === 'staggered' && input.cell.form === 'cylindrical' ? pitchX * 0.866 : cellDep + input.cellGapMm;
    type Drag =
      | { kind: 'arrow'; axis: 'x' | 'z' | 'y'; sign: number; count: number; meta: HandleMeta; startX: number; startY: number; dir2d: Vec2 }
      | { kind: 'corner'; sx: number; sz: number; cols: number; rows: number; meta: HandleMeta; startX: number; startY: number; dirX2d: Vec2; dirZ2d: Vec2 }
      | { kind: 'face'; dim: 'width' | 'depth' | 'height'; sign: number; startVal: number; value: number; meta: HandleMeta; startX: number; startY: number; dir2d: Vec2; mmPerPx: number };
    let drag: Drag | null = null;
    let boxStart: { x: number; y: number } | null = null;
    let wireFrom: number | null = null;
    let hovered: HandleMeta | null = null;
    const setPtr = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      ptr.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      ray.setFromCamera(ptr, camera);
    };
    // 世界方向 → 屏幕单位方向（拖动量按屏幕像素换算，与节距/视角缩放无关）
    const screenDir = (origin: THREE.Vector3, dirWorld: THREE.Vector3): Vec2 => {
      const rect = renderer.domElement.getBoundingClientRect();
      const a = origin.clone().project(camera);
      const b = origin.clone().addScaledVector(dirWorld, 100).project(camera);
      return normalizeScreenDir({ x: (b.x - a.x) * rect.width / 2, y: -(b.y - a.y) * rect.height / 2 });
    };
    const mmPerPxAt = (origin: THREE.Vector3) => {
      const rect = renderer.domElement.getBoundingClientRect();
      const dist = camera.position.distanceTo(origin);
      return (2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) / Math.max(1, rect.height);
    };
    const setHover = (meta: HandleMeta | null) => {
      if (hovered === meta) return;
      if (hovered) hovered.mats.forEach((m) => { m.emissiveIntensity = hovered!.baseEmissive; });
      hovered = meta;
      if (hovered) hovered.mats.forEach((m) => { m.emissiveIntensity = 0.95; });
      renderer.domElement.style.cursor = drag ? 'grabbing' : hovered ? 'grab' : '';
    };
    const clearGhost = () => { groups.ghost.clear(); };
    const ghostMat = new THREE.MeshStandardMaterial({ color: 0xffd166, transparent: true, opacity: 0.45, roughness: 0.5 });
    const ghostRemoveMat = new THREE.MeshStandardMaterial({ color: 0xe05252, transparent: true, opacity: 0.55, roughness: 0.5 });
    const drawGhostCells = (positions: [number, number, number][], remove = false) => {
      clearGhost();
      if (!positions.length) return;
      const ghost = new THREE.InstancedMesh(cellGeo, remove ? ghostRemoveMat : ghostMat, positions.length);
      const gm = new THREE.Matrix4();
      positions.forEach((pos, i) => { gm.makeTranslation(pos[0], pos[1], pos[2]); ghost.setMatrixAt(i, gm); });
      groups.ghost.add(ghost);
    };
    const endDrag = (apply: boolean) => {
      if (!drag) return;
      const d = drag; drag = null; controls.enabled = true; clearGhost();
      d.meta.grp.position.copy(d.meta.origin); // 箭头跟随位移复位（应用后场景重建）
      renderer.domElement.style.cursor = hovered ? 'grab' : '';
      cb.current.onDragLabel?.(null);
      if (!apply) return;
      if (d.kind === 'arrow' && d.count !== 0) cb.current.onArrayDrag?.(d.axis, d.count);
      else if (d.kind === 'corner') cb.current.onCornerDrag?.(d.cols, d.rows);
      else if (d.kind === 'face' && d.value !== d.startVal) cb.current.onFaceDrag?.(d.dim, d.value);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { endDrag(false); wireFrom = null; } };
    addEventListener('keydown', onKey);
    // pointerdown 在 host 上 capture 拦截：OrbitControls 在 canvas 上先注册，
    // 同元素监听按注册顺序执行、capture 无效；祖先 capture 才能在它之前截获手柄拖拽。
    const onDown = (e: PointerEvent) => {
      downAt = Date.now();
      if (!interactive || e.button !== 0) return;
      if (e.shiftKey && !wiringMode && !measureMode) {
        boxStart = { x: e.clientX, y: e.clientY };
        controls.enabled = false;
        e.stopPropagation(); e.preventDefault();
        return;
      }
      setPtr(e);
      const hit = ray.intersectObjects(handleMeshes)[0];
      if (!hit) return;
      const meta = hit.object.userData.handle as HandleMeta;
      e.stopPropagation(); e.preventDefault();
      controls.enabled = false;
      setHover(meta);
      renderer.domElement.style.cursor = 'grabbing';
      const base = { meta, startX: e.clientX, startY: e.clientY };
      if (meta.kind === 'arrow') {
        drag = { kind: 'arrow', axis: meta.axis!, sign: meta.sign!, count: 0, dir2d: screenDir(meta.origin, meta.dirWorld), ...base };
      } else if (meta.kind === 'corner') {
        drag = { kind: 'corner', sx: meta.sx!, sz: meta.sz!,
          cols: output.metrics.cols ?? input.parallel, rows: output.metrics.rows ?? input.series,
          dirX2d: screenDir(meta.origin, new THREE.Vector3(meta.sx!, 0, 0)),
          dirZ2d: screenDir(meta.origin, new THREE.Vector3(0, 0, meta.sz!)), ...base };
      } else {
        const startVal = meta.dim === 'width' ? enc.innerWidthMm : meta.dim === 'depth' ? enc.innerDepthMm : enc.innerHeightMm;
        drag = { kind: 'face', dim: meta.dim!, sign: meta.sign!, startVal, value: startVal,
          dir2d: screenDir(meta.origin, meta.dirWorld), mmPerPx: mmPerPxAt(meta.origin), ...base };
      }
      cb.current.onDragLabel?.(meta.kind === 'arrow' ? '拖动增减数量（向外增、向内减）…' : meta.kind === 'corner' ? '拖动改行列…' : '拖动改箱体内尺寸（5mm 吸附）…');
    };
    const onMove = (e: PointerEvent) => {
      if (boxStart && boxRef.current && hostRef.current) {
        const hostRect = hostRef.current.getBoundingClientRect();
        const x = Math.min(boxStart.x, e.clientX) - hostRect.left, y = Math.min(boxStart.y, e.clientY) - hostRect.top;
        Object.assign(boxRef.current.style, {
          display: 'block', left: `${x}px`, top: `${y}px`,
          width: `${Math.abs(e.clientX - boxStart.x)}px`, height: `${Math.abs(e.clientY - boxStart.y)}px`,
        });
        return;
      }
      if (!drag) {
        // hover 高亮 + grab 光标（仅画布内、无拖拽时）
        if (interactive && e.target === renderer.domElement) {
          setPtr(e);
          const hit = ray.intersectObjects(handleMeshes)[0];
          setHover(hit ? (hit.object.userData.handle as HandleMeta) : null);
        }
        return;
      }
      const dxPx = e.clientX - drag.startX, dyPx = e.clientY - drag.startY;
      if (drag.kind === 'arrow') {
        const raw = screenStepCount(dxPx, dyPx, drag.dir2d);
        const cur = drag.axis === 'x' ? input.parallel : drag.axis === 'z' ? input.series : input.layers;
        const max = drag.axis === 'x' ? 40 : drag.axis === 'z' ? 32 : 6;
        drag.count = clampDelta(cur, Math.max(-12, Math.min(12, raw)), 1, max);
        const pitch = drag.axis === 'x' ? pitchX : drag.axis === 'z' ? pitchZ : cellH + 14;
        // 箭头跟随拖动量伸长/回缩，给出即时反馈
        drag.meta.grp.position.copy(drag.meta.origin).addScaledVector(drag.meta.dirWorld, drag.count * Math.min(pitch, 46));
        const positions: [number, number, number][] = [];
        const topCells = output.cells.filter((c) => (c.layerIndex ?? 0) === input.layers - 1 && (c.packIndex ?? 0) === 0);
        if (drag.count > 0) {
          if (drag.axis === 'x') for (let n = 1; n <= drag.count; n++)
            for (const c of topCells.filter((c) => c.parallelIndex === input.parallel - 1))
              positions.push([c.xMm + drag.sign * pitchX * n, c.yMm + cellH / 2, c.zMm]);
          else if (drag.axis === 'z') for (let n = 1; n <= drag.count; n++)
            for (const c of topCells.filter((c) => c.seriesIndex === input.series - 1))
              positions.push([c.xMm, c.yMm + cellH / 2, c.zMm + drag.sign * pitchZ * n]);
          else for (let n = 1; n <= drag.count; n++)
            for (const c of output.cells.filter((c) => (c.layerIndex ?? 0) === input.layers - 1))
              positions.push([c.xMm, c.yMm + (cellH + 14) * n + cellH / 2, c.zMm]);
        } else if (drag.count < 0) {
          // 负向：红色幽灵盖住将被移除的末列/末排/顶层
          const k = -drag.count;
          const doomed = drag.axis === 'x' ? topCells.filter((c) => c.parallelIndex >= input.parallel - k)
            : drag.axis === 'z' ? topCells.filter((c) => c.seriesIndex >= input.series - k)
            : output.cells.filter((c) => (c.layerIndex ?? 0) >= input.layers - k);
          for (const c of doomed) positions.push([c.xMm, c.yMm + cellH / 2, c.zMm]);
        }
        drawGhostCells(positions.slice(0, 800), drag.count < 0);
        const mm = Math.round(Math.abs(drag.count) * pitch);
        const unit = drag.axis === 'x' ? '列' : drag.axis === 'z' ? '排' : '层';
        const target = drag.axis === 'x' ? `${cur + drag.count}P` : drag.axis === 'z' ? `${cur + drag.count}S` : `${cur + drag.count} 层`;
        cb.current.onDragLabel?.(drag.count === 0 ? '松手取消（Esc 取消）'
          : `${drag.count > 0 ? '+' : '−'}${Math.abs(drag.count)} ${unit}　${mm}mm → ${target}（松手${drag.count > 0 ? '成排' : '移除'}）`);
      } else if (drag.kind === 'corner') {
        const baseCols = output.metrics.cols ?? input.parallel, baseRows = output.metrics.rows ?? input.series;
        drag.cols = Math.max(1, Math.min(40, baseCols + screenStepCount(dxPx, dyPx, drag.dirX2d)));
        drag.rows = Math.max(1, Math.min(40, baseRows + screenStepCount(dxPx, dyPx, drag.dirZ2d)));
        const positions: [number, number, number][] = [];
        for (let rI = 0; rI < drag.rows; rI++) for (let cI = 0; cI < drag.cols; cI++)
          positions.push([(cI - (drag.cols - 1) / 2) * pitchX, cellH / 2, (rI - (drag.rows - 1) / 2) * pitchZ]);
        drawGhostCells(positions.slice(0, 800));
        cb.current.onDragLabel?.(`${drag.cols} 列 × ${drag.rows} 行 = ${drag.cols * drag.rows} 颗（松手按节距重排）`);
      } else {
        const deltaMm = screenDeltaMm(dxPx, dyPx, drag.dir2d, drag.mmPerPx) * (drag.dim === 'height' ? 1 : 2);
        drag.value = snapMm(drag.startVal + deltaMm);
        drag.meta.grp.position.copy(drag.meta.origin).addScaledVector(drag.meta.dirWorld, (drag.value - drag.startVal) / (drag.dim === 'height' ? 1 : 2));
        cb.current.onDragLabel?.(`${drag.dim === 'width' ? '内宽' : drag.dim === 'depth' ? '内深' : '内高'} → ${drag.value}mm（松手应用，撤销可回退）`);
      }
    };
    const onUp = (e: PointerEvent) => {
      if (boxStart) {
        const x1 = Math.min(boxStart.x, e.clientX), x2 = Math.max(boxStart.x, e.clientX);
        const y1 = Math.min(boxStart.y, e.clientY), y2 = Math.max(boxStart.y, e.clientY);
        boxStart = null; controls.enabled = true;
        if (boxRef.current) boxRef.current.style.display = 'none';
        const rect = renderer.domElement.getBoundingClientRect();
        const ids: number[] = [];
        const v = new THREE.Vector3();
        output.cells.forEach((c) => {
          v.set(c.xMm, c.yMm + cellH / 2, c.zMm).project(camera);
          const sx = rect.left + (v.x + 1) / 2 * rect.width, sy = rect.top + (1 - v.y) / 2 * rect.height;
          if (sx >= x1 && sx <= x2 && sy >= y1 && sy <= y2) ids.push(c.index);
        });
        cb.current.onBoxSelect?.(ids);
        return;
      }
      if (drag) { endDrag(true); return; }
      if (Date.now() - downAt > 300 || !interactive || e.target !== renderer.domElement) return;
      setPtr(e);
      const segHit = ray.intersectObjects(busbarMeshes)[0];
      const cellHit = ray.intersectObject(inst)[0];
      const cellIndex = cellHit?.instanceId !== undefined ? output.cells[cellHit.instanceId]?.index : undefined;
      if (measureMode) {
        if (cellIndex !== undefined) cb.current.onMeasureCell?.(cellIndex);
        return;
      }
      if (wiringMode) {
        if (segHit && cellIndex === undefined) { cb.current.onDeleteSegment?.(segHit.object.userData.segmentId as string); return; }
        if (cellIndex !== undefined) {
          if (wireFrom === null) { wireFrom = cellIndex; cb.current.onDragLabel?.(`已选端子 A（#${cellMap.get(cellIndex)?.label ?? cellIndex + 1}），再点端子 B 建立连接`); }
          else { cb.current.onManualLink?.(wireFrom, cellIndex); wireFrom = null; cb.current.onDragLabel?.(null); }
          return;
        }
        if (segHit) cb.current.onDeleteSegment?.(segHit.object.userData.segmentId as string);
        return;
      }
      if (e.shiftKey && cellIndex !== undefined) { cb.current.onToggleCellSelect?.(cellIndex); return; }
      if (segHit) { cb.current.onSelectSegment(segHit.object.userData.segmentId as string); return; }
      if (cellIndex !== undefined) cb.current.onSelectCell?.(cellIndex);
    };
    // e2e 钩子：返回各手柄当前屏幕坐标与方向，供自动化拖拽定位
    (window as unknown as { __openpackHandles?: () => unknown }).__openpackHandles = () => {
      const rect = renderer.domElement.getBoundingClientRect();
      const seen = new Set<HandleMeta>(); const out: Record<string, unknown>[] = [];
      for (const m of handleMeshes) {
        const meta = m.userData.handle as HandleMeta;
        if (seen.has(meta)) continue; seen.add(meta);
        const tip = meta.origin.clone().addScaledVector(meta.dirWorld, meta.kind === 'arrow' ? 78 : 0).project(camera);
        out.push({ kind: meta.kind, axis: meta.axis, sign: meta.sign, dim: meta.dim,
          x: rect.left + (tip.x + 1) / 2 * rect.width, y: rect.top + (1 - tip.y) / 2 * rect.height,
          dir: screenDir(meta.origin, meta.dirWorld) });
      }
      return out;
    };
    host.addEventListener('pointerdown', onDown, true);
    addEventListener('pointermove', onMove);
    addEventListener('pointerup', onUp);
    addEventListener('pointercancel', onUp);

    const resize = () => {
      const w = host.clientWidth || 600, h = host.clientHeight || 420;
      renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize); ro.observe(host);
    const prev = prevCellsRef.current;
    const animFrom = prev && prev.length === output.cells.length ? prev : null;
    const animStart = performance.now();
    prevCellsRef.current = output.cells.map((c) => ({ x: c.xMm, z: c.zMm }));
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (animFrom) {
        const t = Math.min(1, (performance.now() - animStart) / 340);
        if (t < 1) {
          const ease = 1 - Math.pow(1 - t, 3);
          output.cells.forEach((c, i) => {
            const x = animFrom[i].x + (c.xMm - animFrom[i].x) * ease;
            const z = animFrom[i].z + (c.zMm - animFrom[i].z) * ease;
            m4.makeTranslation(x, c.yMm + cellH / 2, z); inst.setMatrixAt(i, m4);
            m4.makeTranslation(x, c.yMm + cellH + 1.5, z); capInst.setMatrixAt(i, m4);
          });
          inst.instanceMatrix.needsUpdate = true; capInst.instanceMatrix.needsUpdate = true;
        }
      }
      controls.update(); renderer.render(scene, camera);
      if (screenshotSeq && screenshotSeq !== shotSeqRef.current) {
        shotSeqRef.current = screenshotSeq;
        const w = host.clientWidth || 600, h = host.clientHeight || 420;
        renderer.setPixelRatio(2); renderer.setSize(w, h);
        renderer.render(scene, camera);
        renderer.domElement.toBlob((blob) => {
          if (!blob) return;
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob); a.download = 'pack-3d.png'; a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        }, 'image/png');
        renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); resize();
      }
    };
    loop();
    return () => {
      cancelAnimationFrame(raf); ro.disconnect(); controls.dispose();
      host.removeEventListener('pointerdown', onDown, true);
      removeEventListener('pointermove', onMove);
      removeEventListener('pointerup', onUp);
      removeEventListener('pointercancel', onUp);
      removeEventListener('keydown', onKey);
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh; mesh.geometry?.dispose?.();
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(mat)) mat.forEach((x) => x.dispose()); else mat?.dispose?.();
      });
      renderer.dispose(); host.removeChild(renderer.domElement);
    };
    // shellColor/logoText/explode 增量更新，避免重建
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputKey, output, selectedSegment, selectedCell, highlightCheck, refInfo, refVisible, refRotate90, refScale,
    interactive, viewPreset, showEnclosure, enclosureOpacity, enclosureEdit, showLabels, showNumbers, showBusbar,
    wiringMode, measureMode, measureCells, selectedCells, sectionPct, screenshotSeq]);

  useEffect(() => {
    const g = groupsRef.current; if (!g.lid) return;
    const e = explode;
    // 分步时序：前 45% 抬盖 → 中段分层 → 后段合箱（演示屏播放走此曲线）
    const lidLift = Math.min(1, e / 0.45), layerLift = Math.max(0, Math.min(1, (e - 0.3) / 0.4));
    g.lid.position.y = lidLift * 200; g.bms.position.y = layerLift * 150; g.busbar.position.y = layerLift * 100;
    g.bracketTop.position.y = layerLift * 52; g.bottom.position.y = -layerLift * 46;
    if (e >= 0.05) g.arrows.visible = false;
  }, [explode, inputKey, output]);

  useEffect(() => {
    if (shellMatRef.current) shellMatRef.current.color.set(shellColor);
    const lid = groupsRef.current.lid?.getObjectByName('lidMesh') as THREE.Mesh | undefined;
    if (lid) (lid.material as THREE.MeshStandardMaterial).color.set(shellColor);
    if (logoMatRef.current) {
      const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 128;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = shellColor; ctx.fillRect(0, 0, 512, 128);
      ctx.fillStyle = '#ffffff'; ctx.font = 'bold 52px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(logoText || 'LOGO', 256, 66);
      const tex = new THREE.CanvasTexture(canvas);
      logoMatRef.current.map?.dispose(); logoMatRef.current.map = tex; logoMatRef.current.needsUpdate = true;
    }
  }, [shellColor, logoText, inputKey, output]);

  return (
    <div ref={hostRef} className="scene-host" aria-label="3D 电池包画布，可 360° 旋转、滚轮缩放、拖箭头增减电芯">
      <div ref={boxRef} className="box-select" style={{ display: 'none' }} />
    </div>
  );
}

function faceNormal(face: Face): THREE.Vector3 {
  return { front: new THREE.Vector3(0, 0, 1), back: new THREE.Vector3(0, 0, -1),
    left: new THREE.Vector3(-1, 0, 0), right: new THREE.Vector3(1, 0, 0),
    top: new THREE.Vector3(0, 1, 0), bottom: new THREE.Vector3(0, -1, 0) }[face];
}
function facePoint(face: Face, u: number, v: number, input: DesignInput, packH: number): THREE.Vector3 {
  const enc = input.enclosure, cy = enc.innerHeightMm / 2 - 8;
  switch (face) {
    case 'front': return new THREE.Vector3(u, cy + v, enc.innerDepthMm / 2 - 16);
    case 'back': return new THREE.Vector3(u, cy + v, -enc.innerDepthMm / 2 + 16);
    case 'left': return new THREE.Vector3(-enc.innerWidthMm / 2 + 16, cy + v, u);
    case 'right': return new THREE.Vector3(enc.innerWidthMm / 2 - 16, cy + v, u);
    case 'top': return new THREE.Vector3(u, packH + 16, v);
    case 'bottom': return new THREE.Vector3(u, -22, v);
  }
}
function orientToFace(obj: THREE.Object3D, face: Face) {
  if (face === 'front' || face === 'back') obj.rotation.x = Math.PI / 2;
  else if (face === 'left' || face === 'right') { obj.rotation.z = Math.PI / 2; obj.rotation.y = Math.PI / 2; }
}
