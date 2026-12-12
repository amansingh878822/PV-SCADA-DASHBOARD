'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useScadaStore } from '@/store/useScadaStore';
import { TopologyType } from '@/types/scada';

interface Props {
  compact?: boolean;
  /** Topology to draw. Defaults to the store's active (confirmed) topology. */
  topology?: TopologyType;
  /** True when drawing a requested topology the device has not confirmed yet. */
  isPreview?: boolean;
}

export default function TopologyGraph({ compact = false, topology, isPreview = false }: Props) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef<number>();
  const offsetRef = useRef(0);
  const prevTopoRef = useRef<string>('');
  const blendRef = useRef(1);

  const { telemetry, activeTopology, selectedAssetId, selectAsset, activeCommand } = useScadaStore();

  const displayTopology: TopologyType = topology ?? activeTopology;

  useEffect(() => {
    if (displayTopology !== prevTopoRef.current) {
      prevTopoRef.current = displayTopology;
      blendRef.current = 0;
    }
  }, [displayTopology]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = 560;
    const H = compact ? 190 : 230;
    canvas.width = W;
    canvas.height = H;

    const pW = compact ? 76 : 88;
    const pH = compact ? 50 : 60;
    const mX = compact ? 20 : 28;
    const gX = (W - mX - 48 - pW * 3) / 2;
    const r1Y = compact ? 16 : 24;
    const r2Y = compact ? H - pH - 16 : H - pH - 24;

    const pos: Record<string, { x: number; y: number }> = {
      PV1: { x: mX,             y: r1Y },
      PV2: { x: mX + pW + gX,  y: r1Y },
      PV3: { x: mX + (pW+gX)*2,y: r1Y },
      PV4: { x: mX,             y: r2Y },
      PV5: { x: mX + pW + gX,  y: r2Y },
      PV6: { x: mX + (pW+gX)*2,y: r2Y },
    };

    const statusColor = (p: any) => {
      if (p.status === 'SHADED')       return '#FFA726';
      if (p.status === 'SENSOR_FAULT') return '#F44336';
      if (p.quality === 'BAD')         return '#F44336';
      return '#1BA97F';
    };

    const drawPath = (fromId: string, toId: string, color: string, dashed = true) => {
      const a = pos[fromId]; const b = pos[toId];
      ctx.beginPath();
      ctx.moveTo(a.x + pW, a.y + pH / 2);
      ctx.lineTo(b.x,     b.y + pH / 2);
      ctx.strokeStyle = color;
      ctx.lineWidth   = 2;
      if (dashed) {
        ctx.setLineDash([8, 5]);
        ctx.lineDashOffset = -offsetRef.current;
      } else {
        ctx.setLineDash([]);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    };

    const render = () => {
      offsetRef.current = (offsetRef.current + 0.6) % 16;
      if (blendRef.current < 1) blendRef.current = Math.min(1, blendRef.current + 0.04);

      ctx.clearRect(0, 0, W, H);

      // Grid background
      ctx.strokeStyle = 'rgba(0,0,0,0.03)';
      ctx.lineWidth = 1;
      for (let x = 0; x < W; x += 24) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
      for (let y = 0; y < H; y += 24) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

      const isSafeOff = displayTopology === 'SAFE_OFF' || activeCommand?.state === 'SAFE_ISOLATION';
      // A preview never uses the confirmed-state green: it is drawn amber so it cannot be
      // mistaken for the array having actually switched.
      const lineMain   = isPreview ? '#E65100' : '#1BA97F';
      const lineAccent = isPreview ? '#F59E0B' : '#25C593';

      if (isSafeOff) {
        ctx.fillStyle = 'rgba(244,67,54,0.05)';
        ctx.fillRect(0, 0, W, H);
        ctx.fillStyle = '#F44336';
        ctx.font = `700 ${compact ? '10' : '11'}px monospace`;
        ctx.textAlign = 'center';
        ctx.fillText(isPreview ? 'SAFE / OFF — ISOLATION (PREVIEW)' : 'SAFE / OFF — ELECTRICAL ISOLATION', W / 2, H / 2);
      } else {
        ctx.globalAlpha = blendRef.current;

        if (displayTopology === '3S2P') {
          const pv5Data = telemetry.panels.find(p => p.id === 'PV5');
          const cA = lineMain;
          const cB = (!isPreview && pv5Data?.status === 'SHADED') ? '#FFA726' : lineMain;
          drawPath('PV1','PV2', cA); drawPath('PV2','PV3', cA);
          drawPath('PV4','PV5', cB); drawPath('PV5','PV6', cB);
          
          const busX = pos.PV3.x + pW + 14;
          const midY = (r1Y + pH / 2 + r2Y + pH / 2) / 2;
          ctx.setLineDash([]);
          ctx.strokeStyle = lineAccent; ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.moveTo(pos.PV3.x + pW, pos.PV3.y + pH / 2); ctx.lineTo(busX, pos.PV3.y + pH / 2); ctx.lineTo(busX, midY); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(pos.PV6.x + pW, pos.PV6.y + pH / 2); ctx.lineTo(busX, pos.PV6.y + pH / 2); ctx.lineTo(busX, midY); ctx.stroke();
          ctx.beginPath(); ctx.moveTo(busX, midY); ctx.lineTo(busX + 16, midY); ctx.stroke();
          ctx.fillStyle = lineAccent;
          ctx.beginPath(); ctx.moveTo(busX+16, midY-4); ctx.lineTo(busX+24, midY); ctx.lineTo(busX+16, midY+4); ctx.fill();
        } else if (displayTopology === '2S3P') {
          const pairs: [string,string][] = [['PV1','PV2'],['PV3','PV4'],['PV5','PV6']];
          pairs.forEach(([a,b]) => {
            const pA = pos[a]; const pB = pos[b];
            ctx.strokeStyle = lineMain; ctx.lineWidth = 2; ctx.setLineDash([8,5]); ctx.lineDashOffset = -offsetRef.current;
            ctx.beginPath(); ctx.moveTo(pA.x+pW/2, pA.y+pH); ctx.lineTo(pB.x+pW/2, pB.y); ctx.stroke(); ctx.setLineDash([]);
          });
        } else {
          // 6P
          const topY = r1Y - 12; const botY = r2Y + pH + 10;
          ctx.strokeStyle = lineMain; ctx.lineWidth = 1.5; ctx.setLineDash([5,4]); ctx.lineDashOffset = -offsetRef.current;
          ['PV1','PV2','PV3'].forEach(id => {
            ctx.beginPath(); ctx.moveTo(pos[id].x+pW/2, pos[id].y); ctx.lineTo(pos[id].x+pW/2, topY); ctx.stroke();
          });
          ['PV4','PV5','PV6'].forEach(id => {
            ctx.beginPath(); ctx.moveTo(pos[id].x+pW/2, pos[id].y+pH); ctx.lineTo(pos[id].x+pW/2, botY); ctx.stroke();
          });
          ctx.setLineDash([]); ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.moveTo(pos.PV1.x+pW/2, topY); ctx.lineTo(pos.PV3.x+pW/2, topY); ctx.stroke();
          ctx.strokeStyle = lineAccent;
          ctx.beginPath(); ctx.moveTo(pos.PV4.x+pW/2, botY); ctx.lineTo(pos.PV6.x+pW/2, botY); ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      // Dashed frame marks the whole drawing as a preview.
      if (isPreview) {
        ctx.strokeStyle = '#E65100';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([6, 4]);
        ctx.strokeRect(2, 2, W - 4, H - 4);
        ctx.setLineDash([]);
      }

      // Draw panel nodes
      Object.entries(pos).forEach(([id, p]) => {
        const pData = telemetry.panels.find(x => x.id === id);
        const isSel = selectedAssetId === id;
        const sc = pData ? statusColor(pData) : '#1BA97F';

        let bg = '#ffffff', border = '#E8EEF4';
        if (isSafeOff)               { bg = '#FFEBEE'; border = '#F44336'; }
        else if (sc === '#FFA726')   { bg = '#FFF8F0'; border = '#FFA726'; }
        else if (sc === '#F44336')   { bg = '#FFEBEE'; border = '#F44336'; }
        if (isSel)                   { bg = '#E8F7F2'; border = '#1BA97F'; }

        ctx.shadowColor = isSel ? 'rgba(27,169,127,0.3)' : 'rgba(0,0,0,0.06)';
        ctx.shadowBlur  = isSel ? 10 : 4;

        ctx.fillStyle = bg;
        ctx.beginPath();
        (ctx as any).roundRect?.(p.x, p.y, pW, pH, 6) ?? ctx.rect(p.x, p.y, pW, pH);
        ctx.fill();

        ctx.shadowBlur = 0;
        ctx.strokeStyle = border;
        ctx.lineWidth   = isSel ? 2 : 1.5;
        ctx.setLineDash([]);
        ctx.stroke();

        // Status dot
        ctx.fillStyle = sc;
        ctx.beginPath(); ctx.arc(p.x + pW - 9, p.y + 9, 3.5, 0, Math.PI * 2); ctx.fill();

        // Panel ID
        ctx.fillStyle   = '#1E2A38';
        ctx.textAlign   = 'left';
        ctx.font        = `700 ${compact ? '10' : '11'}px sans-serif`;
        ctx.fillText(id, p.x + 8, p.y + 15);

        if (pData && !compact) {
          ctx.fillStyle = '#7A90A7'; ctx.font = '400 9px monospace';
          ctx.fillText(`${pData.voltage.toFixed(1)}V ${pData.power.toFixed(2)}W`, p.x + 8, p.y + 30);
          ctx.fillStyle = sc === '#1BA97F' ? '#1BA97F' : sc;
          ctx.font = '600 9px monospace';
          ctx.fillText(`H:${(pData.healthIndex * 100).toFixed(0)}%`, p.x + 8, p.y + 44);
        }
      });

      rafRef.current = requestAnimationFrame(render);
    };

    render();
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, [telemetry, displayTopology, isPreview, selectedAssetId, activeCommand, compact]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect  = canvas.getBoundingClientRect();
    const cx    = (e.clientX - rect.left) * (canvas.width / rect.width);
    const cy    = (e.clientY - rect.top)  * (canvas.height / rect.height);

    const W  = 560;
    const H  = compact ? 190 : 230;
    const pW = compact ? 76 : 88;
    const pH = compact ? 50 : 60;
    const mX = compact ? 20 : 28;
    const gX = (W - mX - 48 - pW * 3) / 2;
    const r1Y = compact ? 16 : 24;
    const r2Y = compact ? H - pH - 16 : H - pH - 24;

    const pos: Record<string, { x: number; y: number }> = {
      PV1:{x:mX,y:r1Y}, PV2:{x:mX+pW+gX,y:r1Y}, PV3:{x:mX+(pW+gX)*2,y:r1Y},
      PV4:{x:mX,y:r2Y}, PV5:{x:mX+pW+gX,y:r2Y}, PV6:{x:mX+(pW+gX)*2,y:r2Y},
    };

    for (const [id, p] of Object.entries(pos)) {
      if (cx >= p.x && cx <= p.x + pW && cy >= p.y && cy <= p.y + pH) {
        selectAsset(selectedAssetId === id ? null : id);
        return;
      }
    }
    selectAsset(null);
  };

  return (
    <div ref={containerRef} style={{ width: '100%', maxWidth: '100%', overflow: 'hidden' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 6 }}>
        <div style={{ display: 'flex', gap: 10, fontSize: '0.68rem', color: '#7A90A7' }}>
          <span><span style={{ display:'inline-block',width:8,height:8,borderRadius:2,background:'#1BA97F',marginRight:4 }}/>Active</span>
          <span><span style={{ display:'inline-block',width:8,height:8,borderRadius:2,background:'#FFA726',marginRight:4 }}/>Shaded</span>
          <span><span style={{ display:'inline-block',width:8,height:8,borderRadius:2,background:'#F44336',marginRight:4 }}/>Fault</span>
        </div>
        <span style={{ fontFamily:'monospace',fontWeight:700,color: isPreview ? '#E65100' : '#1BA97F',fontSize:'0.8rem' }}>
          {displayTopology}{isPreview ? ' · PREVIEW' : ''}
        </span>
      </div>

      <div style={{ width: '100%', position: 'relative' }}>
        <canvas
          ref={canvasRef}
          onClick={handleClick}
          className="rv-topo-canvas"
          style={{ width: '100%', height: 'auto', display: 'block', cursor: 'pointer', borderRadius: 8, aspectRatio: '560/230' }}
        />
      </div>

      {selectedAssetId && (
        <div style={{ marginTop: 6, padding: '4px 10px', background:'#E8F7F2', borderRadius:6, fontSize:'0.72rem', color:'#1BA97F', fontWeight:600 }}>
          Selected: {selectedAssetId} (click again to clear)
        </div>
      )}
    </div>
  );
}
