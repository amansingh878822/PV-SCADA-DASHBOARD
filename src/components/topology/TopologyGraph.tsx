'use client';

import React, { useEffect, useRef } from 'react';
import { useScadaStore } from '@/store/useScadaStore';
import { TopologyType } from '@/types/scada';
import { TOPOLOGY_DEFS } from '@/services/topologyModel';

interface Props {
  compact?: boolean;
  /** Topology to draw. Defaults to the store's active (confirmed) topology. */
  topology?: TopologyType;
  /** True when drawing a requested topology the device has not confirmed yet. */
  isPreview?: boolean;
}

const W = 600;
const PAD = 10;
const BUS_X = W - 26;

/**
 * Draws the array as it is actually wired for the active topology:
 * one row per series string, modules linked in series along the row, and one
 * rail per string onto the common bus. Nothing here is decorative — the
 * geometry comes from the same topology definition the electrical model uses.
 */
export default function TopologyGraph({ compact = false, topology, isPreview = false }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { telemetry, activeTopology, selectedAssetId, selectAsset } = useScadaStore();

  const displayTopology: TopologyType = topology ?? activeTopology;
  const def = TOPOLOGY_DEFS[displayTopology];

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const H = compact ? 190 : 236;
    const dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    const lineMain = isPreview ? '#B45309' : '#12805C';
    const lineBus = isPreview ? '#B45309' : '#0F5132';
    const isolated = displayTopology === 'SAFE_OFF';

    // Strings to lay out: real strings, or one per module for 6P / isolated.
    const strings: string[][] = isolated
      ? [['PV1', 'PV2', 'PV3'], ['PV4', 'PV5', 'PV6']]
      : def.strings.length
        ? def.strings
        : [['PV1', 'PV2', 'PV3'], ['PV4', 'PV5', 'PV6']];

    const rowCount = strings.length;
    const top = 8;
    const usableH = H - top - 8;
    const rowH = usableH / rowCount;
    const pH = Math.min(compact ? 40 : 46, rowH - 16);
    const labelH = 11;

    const boxFor = (rowIndex: number, colIndex: number, colsInRow: number) => {
      const gap = 16;
      const availW = BUS_X - PAD - 18;
      const pW = Math.min(compact ? 74 : 92, (availW - gap * (colsInRow - 1)) / colsInRow);
      const totalW = pW * colsInRow + gap * (colsInRow - 1);
      const startX = PAD + Math.max(0, (availW - totalW) / 2);
      const x = startX + colIndex * (pW + gap);
      const y = top + rowIndex * rowH + (rowH - pH) / 2;
      return { x, y, w: pW, h: pH };
    };

    // ── strings: series links, then one rail per string onto the bus ──
    strings.forEach((row, r) => {
      const boxes = row.map((id, c) => ({ id, ...boxFor(r, c, row.length) }));
      const midY = boxes[0].y + boxes[0].h / 2;

      // series links inside the string
      ctx.strokeStyle = lineMain;
      ctx.lineWidth = 2;
      ctx.setLineDash([]);
      for (let i = 0; i < boxes.length - 1; i++) {
        const a = boxes[i];
        const b = boxes[i + 1];
        ctx.beginPath();
        ctx.moveTo(a.x + a.w, midY);
        ctx.lineTo(b.x, midY);
        ctx.stroke();
        // junction dots at the module terminals
        [a.x + a.w, b.x].forEach(x => {
          ctx.fillStyle = lineMain;
          ctx.beginPath(); ctx.arc(x, midY, 2.4, 0, Math.PI * 2); ctx.fill();
        });
      }

      if (!isolated) {
        // rail from the end of the string to the bus
        const last = boxes[boxes.length - 1];
        ctx.beginPath();
        ctx.moveTo(last.x + last.w, midY);
        ctx.lineTo(BUS_X, midY);
        ctx.stroke();
        ctx.fillStyle = lineMain;
        ctx.beginPath(); ctx.arc(BUS_X, midY, 2.6, 0, Math.PI * 2); ctx.fill();
      }
    });

    // ── the bus itself ──
    if (!isolated) {
      const firstY = top + rowH / 2;
      const lastY = top + (rowCount - 0.5) * rowH;
      ctx.strokeStyle = lineBus;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(BUS_X, Math.min(firstY, lastY));
      ctx.lineTo(BUS_X, Math.max(firstY, lastY));
      ctx.stroke();
      ctx.fillStyle = lineBus;
      ctx.font = '600 9px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('BUS', BUS_X, Math.max(firstY, lastY) + 12);
    } else {
      // open contactor, drawn as a break in the bus
      ctx.strokeStyle = '#C62828';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(BUS_X, top + 10);
      ctx.lineTo(BUS_X, H - 26);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = '#C62828';
      ctx.font = '700 9px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('OPEN', BUS_X, H - 12);
    }

    // ── module boxes on top of the wiring ──
    strings.forEach((row, r) => {
      row.forEach((id, c) => {
        const box = boxFor(r, c, row.length);
        const p = telemetry.panels.find(x => x.id === id);
        const isSel = selectedAssetId === id;
        const shaded = p?.status === 'SHADED';
        const fault = p?.status === 'SENSOR_FAULT' || p?.quality === 'BAD';

        const bg = isSel ? '#E8F5F0' : fault ? '#FEF2F2' : shaded ? '#FFF8ED' : '#FFFFFF';
        const border = isSel ? '#12805C' : fault ? '#DC2626' : shaded ? '#D97706' : '#DDE5EC';

        ctx.fillStyle = bg;
        ctx.beginPath();
        (ctx as any).roundRect?.(box.x, box.y, box.w, box.h, 6) ?? ctx.rect(box.x, box.y, box.w, box.h);
        ctx.fill();
        ctx.strokeStyle = border;
        ctx.lineWidth = isSel ? 2 : 1.25;
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.fillStyle = '#0F1B26';
        ctx.font = '700 11px ui-sans-serif, system-ui, sans-serif';
        ctx.fillText(id, box.x + 7, box.y + 15);

        if (!compact && p) {
          ctx.fillStyle = '#5B6B7A';
          ctx.font = '500 9px ui-monospace, monospace';
          ctx.fillText(`${p.voltage.toFixed(1)} V`, box.x + 7, box.y + 15 + labelH);
          ctx.fillText(`${p.power.toFixed(2)} W`, box.x + 7, box.y + 15 + labelH * 2);
        }

        ctx.fillStyle = fault ? '#DC2626' : shaded ? '#D97706' : '#12805C';
        ctx.beginPath();
        ctx.arc(box.x + box.w - 8, box.y + 8, 3, 0, Math.PI * 2);
        ctx.fill();
      });
    });

    if (isPreview) {
      ctx.strokeStyle = '#B45309';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(1.5, 1.5, W - 3, H - 3);
      ctx.setLineDash([]);
    }
  }, [telemetry, displayTopology, isPreview, selectedAssetId, compact, def, stringsKey(def, displayTopology)]);

  const handleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const cx = (e.clientX - rect.left) * (W / rect.width);
    const cy = (e.clientY - rect.top) * (W / rect.width);

    const isolated = displayTopology === 'SAFE_OFF';
    const strings: string[][] = isolated
      ? [['PV1', 'PV2', 'PV3'], ['PV4', 'PV5', 'PV6']]
      : def.strings.length ? def.strings : [['PV1', 'PV2', 'PV3'], ['PV4', 'PV5', 'PV6']];
    const H = compact ? 190 : 236;
    const top = 8;
    const rowH = (H - top - 8) / strings.length;
    const pH = Math.min(compact ? 40 : 46, rowH - 16);
    const gap = 16;
    const availW = BUS_X - PAD - 18;

    for (let r = 0; r < strings.length; r++) {
      const cols = strings[r].length;
      const pW = Math.min(compact ? 74 : 92, (availW - gap * (cols - 1)) / cols);
      const totalW = pW * cols + gap * (cols - 1);
      const startX = PAD + Math.max(0, (availW - totalW) / 2);
      const y = top + r * rowH + (rowH - pH) / 2;
      for (let c = 0; c < cols; c++) {
        const x = startX + c * (pW + gap);
        if (cx >= x && cx <= x + pW && cy >= y && cy <= y + pH) {
          const id = strings[r][c];
          selectAsset(selectedAssetId === id ? null : id);
          return;
        }
      }
    }
    selectAsset(null);
  };

  return (
    <div style={{ width: '100%', maxWidth: '100%', overflow: 'hidden' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, flexWrap: 'wrap', gap: 6 }}>
        <div style={{ display: 'flex', gap: 12, fontSize: '0.68rem', color: '#5B6B7A' }}>
          <span><span style={{ display: 'inline-block', width: 7, height: 7, borderRadius: 2, background: '#12805C', marginRight: 4 }} />Normal</span>
          <span><span style={{ display: 'inline-block', width: 7, height: 7, borderRadius: 2, background: '#D97706', marginRight: 4 }} />Shaded</span>
          <span><span style={{ display: 'inline-block', width: 7, height: 7, borderRadius: 2, background: '#DC2626', marginRight: 4 }} />Fault</span>
        </div>
        <span style={{ fontFamily: 'ui-monospace, monospace', fontWeight: 700, color: isPreview ? '#B45309' : '#12805C', fontSize: '0.78rem' }}>
          {def.description}
        </span>
      </div>

      <canvas
        ref={canvasRef}
        onClick={handleClick}
        style={{ width: '100%', height: 'auto', display: 'block', cursor: 'pointer', borderRadius: 8, aspectRatio: `${W}/${compact ? 190 : 236}` }}
      />

      {selectedAssetId && (
        <div style={{ marginTop: 6, padding: '4px 10px', background: '#E8F5F0', borderRadius: 6, fontSize: '0.72rem', color: '#12805C', fontWeight: 600 }}>
          Selected: {selectedAssetId} (click again to clear)
        </div>
      )}
    </div>
  );
}

/** Cheap dependency key so the canvas redraws when the wiring changes shape. */
function stringsKey(def: { strings: string[][] }, topology: string): string {
  return `${topology}:${def.strings.map(s => s.join('-')).join('|')}`;
}
