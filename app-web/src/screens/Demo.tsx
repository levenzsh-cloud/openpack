import { useEffect, useMemo, useRef, useState } from 'react';
import { Film, Link2, Pause, Play, UserCheck } from 'lucide-react';
import { download } from '../share';
import PackScene from '../components/PackScene';
import { Card, Field, Seg } from '../components/ui';
import { designFallback } from '../fallbackEngine';
import { encodeShare } from '../share';
import { useStore } from '../store';
import { money, type DesignInput } from '../types';

export default function Demo() {
  const s = useStore();
  const { input, output } = s;
  const [playing, setPlaying] = useState(false);
  const [confirmName, setConfirmName] = useState('');
  const [recording, setRecording] = useState(false);
  const exportWebm = async () => {
    const canvas = document.querySelector<HTMLCanvasElement>('.scene-host canvas');
    if (!canvas || typeof MediaRecorder === 'undefined' || !canvas.captureStream) {
      s.toastMsg('当前浏览器不支持 canvas 录制（MediaRecorder），无法导出 webm'); return;
    }
    setRecording(true); s.set({ explode: 0 });
    await new Promise((r) => setTimeout(r, 120));
    const stream = canvas.captureStream(30);
    const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
    const rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 6_000_000 } : undefined);
    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    const done = new Promise<void>((resolve) => { rec.onstop = () => resolve(); });
    rec.start(200);
    const t0 = performance.now();
    await new Promise<void>((resolve) => {
      const tick = (now: number) => {
        const t = Math.min(1, (now - t0) / 2800);
        s.set({ explode: t });
        if (t < 1) requestAnimationFrame(tick); else resolve();
      };
      requestAnimationFrame(tick);
    });
    await new Promise((r) => setTimeout(r, 250));
    rec.stop(); await done;
    download(`装配爆炸-${input.series}S${input.parallel}P.webm`, new Blob(chunks, { type: 'video/webm' }));
    setRecording(false);
    s.toastMsg('爆炸动画 webm 已导出');
  };
  const rafRef = useRef(0);
  useEffect(() => {
    if (!playing) return;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000; last = now;
      const cur = useStore.getState().explode;
      const next = cur + dt * 0.35;
      if (next >= 1) { s.set({ explode: 1 }); setPlaying(false); return; }
      s.set({ explode: next }); rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing]);
  const compareInput: DesignInput = useMemo(() => ({ ...input, arrangement: s.compareArrangement }), [input, s.compareArrangement]);
  const compareOut = useMemo(() => designFallback(compareInput, { balanceFixed: s.balanceFixed }), [compareInput, s.balanceFixed]);
  const shareUrl = `${location.origin}${location.pathname}#p=${encodeShare(input, { shellColor: s.shellColor, logoText: s.logoText })}`;
  const rows: [string, string, string][] = [
    ['排法', input.arrangement === 'straight' ? '直排' : '错排', s.compareArrangement === 'straight' ? '直排' : '错排'],
    ['外形 mm', `${output.metrics.packWidthMm}×${output.metrics.packDepthMm}`, `${compareOut.metrics.packWidthMm}×${compareOut.metrics.packDepthMm}`],
    ['重量', `${output.metrics.weightKg}kg`, `${compareOut.metrics.weightKg}kg`],
    ['成本', money(output.metrics.costCny), money(compareOut.metrics.costCny)],
    ['售价', money(output.metrics.unitPriceCny), money(compareOut.metrics.unitPriceCny)],
    ['箱体余量', `${Math.min(output.marginsMm.left, output.marginsMm.front).toFixed(0)}mm`, `${Math.min(compareOut.marginsMm.left, compareOut.marginsMm.front).toFixed(0)}mm`],
  ];
  return (
    <div className="screen-grid demo">
      <div className="col wide">
        <div className="canvas-wrap tall">
          <PackScene input={input} output={output} explode={s.explode} shellColor={s.shellColor} logoText={s.logoText}
            selectedSegment={s.selectedSegment} onSelectSegment={(id) => s.set({ selectedSegment: id })} />
          <div className="explode-bar">
            <button className="btn sm" onClick={() => { if (s.explode >= 1) s.set({ explode: 0 }); setPlaying(!playing); }}>
              {playing ? <Pause size={14} /> : <Play size={14} />} {playing ? '暂停' : '播放爆炸'}
            </button>
            <input type="range" min={0} max={1} step={0.01} value={s.explode} aria-label="爆炸程度"
              onChange={(e) => s.set({ explode: Number(e.target.value) })} />
            <span>{Math.round(s.explode * 100)}%</span>
            <button className="btn sm" disabled={recording} onClick={() => void exportWebm()}>
              <Film size={14} /> {recording ? '录制中…' : '导出 webm'}</button>
          </div>
        </div>
        <Card title="双方案对比" right={
          <Seg value={s.compareArrangement} onChange={(v) => s.set({ compareArrangement: v })}
            options={[{ v: 'straight', label: '对比直排' }, { v: 'staggered', label: '对比错排' }]} />}>
          <table className="tbl"><thead><tr><th>项</th><th>当前方案</th><th>对比方案</th></tr></thead>
            <tbody>{rows.map(([k, a, b]) => <tr key={k}><td>{k}</td><td>{a}</td><td className={a !== b ? 'diff' : ''}>{b}</td></tr>)}</tbody></table>
          <p className="muted sm">对比方案与当前方案同电芯/串并/材质，仅排法不同；设计屏改材质后此处同步。</p>
        </Card>
      </div>
      <div className="col">
        <Card title="外壳与品牌">
          <Field label="外壳颜色"><span className="row">
            <input type="color" value={s.shellColor} onChange={(e) => s.set({ shellColor: e.target.value })} />
            {['#2f6f4f', '#274b73', '#8a3324', '#3a3f47', '#c8a028'].map((c) => (
              <button key={c} className="color-dot" style={{ background: c }} aria-label={`外壳色 ${c}`} onClick={() => s.set({ shellColor: c })} />
            ))}</span></Field>
          <Field label="LOGO 文字"><input value={s.logoText} onChange={(e) => s.set({ logoText: e.target.value })} /></Field>
        </Card>
        <Card title="分享给客户">
          <p className="muted">方案压进链接（#p=），微信发一条对方打开即还原，不登录、不经服务器。</p>
          <input readOnly value={shareUrl} onFocus={(e) => e.target.select()} aria-label="分享链接" />
          <button className="btn primary full" onClick={async () => {
            history.replaceState(null, '', shareUrl);
            try { await navigator.clipboard.writeText(shareUrl); s.toastMsg('分享链接已复制'); }
            catch { s.toastMsg('已写入地址栏，请手动复制'); }
          }}><Link2 size={15} /> 复制分享链接</button>
        </Card>
        <Card title="客户确认记录">
          <div className="row">
            <input placeholder="确认人姓名" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} />
            <button className="btn" onClick={() => {
              if (!confirmName.trim()) { s.toastMsg('请填确认人姓名'); return; }
              s.set({ confirmations: [{ name: confirmName.trim(), at: new Date().toLocaleString('zh-CN'), version: `${input.series}S${input.parallel}P ${output.metrics.voltageV}V${output.metrics.capacityAh}Ah` }, ...s.confirmations] });
              setConfirmName(''); s.toastMsg('已记录客户确认（本地留痕）');
            }}><UserCheck size={15} /> 确认此版</button>
          </div>
          <ul className="confirm-list">
            {s.confirmations.map((c, i) => <li key={i}><strong>{c.name}</strong> · {c.version}<span>{c.at}</span></li>)}
            {!s.confirmations.length && <li className="muted">暂无确认记录。确认后改版应生成新版本并提示差异。</li>}
          </ul>
        </Card>
      </div>
    </div>
  );
}
