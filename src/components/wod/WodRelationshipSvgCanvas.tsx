import React, { useRef, useState } from 'react';
import type { TranslateFn } from '../../core/i18n';
import {
  clampNodeCoords, RELATIONSHIP_MAP_HEIGHT, RELATIONSHIP_MAP_WIDTH,
  type RelationshipEdge, type RelationshipEdgeTone, type RelationshipNode,
} from '../../core/sheetModel';

interface WodRelationshipSvgCanvasProps {
  nodes: RelationshipNode[];
  edges: RelationshipEdge[];
  selectedNodeId: string | null;
  t: TranslateFn;
  onSelectNode: (id: string) => void;
  onMoveNode: (id: string, x: number, y: number) => void;
  onEditEdge: (edge: RelationshipEdge) => void;
}

const EDGE_DASH: Record<RelationshipEdgeTone, string | undefined> = { bond: undefined, neutral: '10 6', strain: '3 5', hostile: undefined };
const TONES: RelationshipEdgeTone[] = ['bond', 'neutral', 'strain', 'hostile'];
const ARROW_DELTA: Record<string, [number, number]> = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] };
const shortText = (value: string, max = 18) => (value.length > max ? `${value.slice(0, max - 1)}…` : value);

export const WodRelationshipSvgCanvas: React.FC<WodRelationshipSvgCanvasProps> = ({
  nodes, edges, selectedNodeId, t, onSelectNode, onMoveNode, onEditEdge,
}) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<{ id: string; x: number; y: number; ox: number; oy: number; sx: number; sy: number; moved: boolean } | null>(null);

  const toSvgCoords = (clientX: number, clientY: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return null;
    const x = ((clientX - rect.left) / rect.width) * RELATIONSHIP_MAP_WIDTH;
    const y = ((clientY - rect.top) / rect.height) * RELATIONSHIP_MAP_HEIGHT;
    return clampNodeCoords(Math.round(x), Math.round(y));
  };

  const posOf = (n: RelationshipNode) => (drag && drag.id === n.id ? { x: drag.x, y: drag.y } : { x: n.x, y: n.y });
  const nodeMap = new Map(nodes.map((n) => [n.id, posOf(n)]));

  const handleNodeKeyDown = (e: React.KeyboardEvent<SVGGElement>, node: RelationshipNode) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelectNode(node.id); return; }
    const step = ARROW_DELTA[e.key];
    if (!step) return;
    e.preventDefault();
    const next = clampNodeCoords(node.x + step[0], node.y + step[1]);
    onMoveNode(node.id, next.x, next.y);
  };

  if (nodes.length === 0) {
    return (
      <div className="wod-relmap-empty bento-card p-6 text-center">
        <p className="font-mono-tech text-xs font-bold uppercase text-[var(--ink-primary)]">{t('wod.relMap.emptyTitle')}</p>
        <p className="font-ui text-xs text-[var(--ink-muted)] mt-1">{t('wod.relMap.emptyHint')}</p>
      </div>
    );
  }

  return (
    <div className="wod-relmap-canvas bento-card">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${RELATIONSHIP_MAP_WIDTH} ${RELATIONSHIP_MAP_HEIGHT}`}
        role="group"
        aria-label={t('wod.relMap.canvasAria')}
        data-testid="relmap-svg-canvas"
        className="wod-relmap-svg"
      >
        <defs>
          <marker id="wod-relmap-arrow" viewBox="0 0 10 10" refX="10" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
            <path d="M 0 1 L 10 5 L 0 9 z" fill="currentColor" />
          </marker>
        </defs>

        {edges.map((edge) => {
          const src = nodeMap.get(edge.sourceId), dst = nodeMap.get(edge.targetId);
          if (!src || !dst) return null;
          const dx = dst.x - src.x, dy = dst.y - src.y, len = Math.hypot(dx, dy) || 1;
          const trim = edge.directional && len > 1 ? Math.min(0.45, Math.min(70 / Math.max(Math.abs(dx), 1e-6), 25 / Math.max(Math.abs(dy), 1e-6))) : 0;
          const endX = dst.x - dx * trim, endY = dst.y - dy * trim;
          const nx = (-dy / len) * 3, ny = (dx / len) * 3, mx = (src.x + dst.x) / 2, my = (src.y + dst.y) / 2;
          const labelText = shortText(edge.label, 16), pillW = Math.max(54, labelText.length * 6.8 + 14);
          return (
            <g key={edge.id} data-testid={`relmap-edge-${edge.id}`}>
              {edge.tone === 'hostile' ? (
                <>
                  <line x1={src.x + nx} y1={src.y + ny} x2={endX + nx} y2={endY + ny} className="wod-relmap-edge wod-relmap-edge-hostile" />
                  <line x1={src.x - nx} y1={src.y - ny} x2={endX - nx} y2={endY - ny} className="wod-relmap-edge wod-relmap-edge-hostile" />
                  {edge.directional && <line x1={src.x} y1={src.y} x2={endX} y2={endY} stroke="transparent" markerEnd="url(#wod-relmap-arrow)" />}
                </>
              ) : (
                <line
                  x1={src.x} y1={src.y} x2={endX} y2={endY}
                  strokeDasharray={EDGE_DASH[edge.tone]}
                  markerEnd={edge.directional ? 'url(#wod-relmap-arrow)' : undefined}
                  className={`wod-relmap-edge wod-relmap-edge-${edge.tone}`}
                />
              )}
              <g
                role="button" tabIndex={0}
                aria-label={`${edge.label} — ${t(`wod.relMap.tone.${edge.tone}`)}`}
                onClick={() => onEditEdge(edge)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onEditEdge(edge); }
                }}
                className="wod-relmap-edge-label"
              >
                <rect x={mx - pillW / 2} y={my - 11} width={pillW} height={22} rx={4} />
                <text x={mx} y={my + 4} textAnchor="middle">{labelText}</text>
              </g>
            </g>
          );
        })}

        {nodes.map((node) => {
          const pos = posOf(node);
          const isSelected = selectedNodeId === node.id;
          return (
            <g
              key={node.id} role="button" tabIndex={0} aria-pressed={isSelected}
              aria-label={`${node.label} — ${t(`wod.relMap.kind.${node.kind}`)}`}
              data-testid={`relmap-node-${node.id}`}
              transform={`translate(${pos.x}, ${pos.y})`}
              className={`wod-relmap-node${node.kind === 'pc' ? ' is-pc' : ''}${isSelected ? ' is-selected' : ''}`}
              onPointerDown={(e) => {
                if (e.pointerType === 'mouse' && e.button !== 0) return;
                e.currentTarget.setPointerCapture?.(e.pointerId);
                onSelectNode(node.id);
                const pt = toSvgCoords(e.clientX, e.clientY);
                setDrag({ id: node.id, x: node.x, y: node.y, ox: pt ? node.x - pt.x : 0, oy: pt ? node.y - pt.y : 0, sx: pt?.x ?? node.x, sy: pt?.y ?? node.y, moved: false });
              }}
              onPointerMove={(e) => {
                if (!drag || drag.id !== node.id) return;
                const pt = toSvgCoords(e.clientX, e.clientY);
                if (!pt) return;
                const moved = drag.moved || Math.hypot(pt.x - drag.sx, pt.y - drag.sy) >= 4;
                if (moved) setDrag({ ...drag, ...clampNodeCoords(Math.round(pt.x + drag.ox), Math.round(pt.y + drag.oy)), moved: true });
              }}
              onPointerUp={(e) => {
                if (!drag || drag.id !== node.id) return;
                try { e.currentTarget.releasePointerCapture?.(e.pointerId); } catch {}
                if (drag.moved) onMoveNode(node.id, drag.x, drag.y);
                setDrag(null);
              }}
              onPointerCancel={() => setDrag(null)}
              onKeyDown={(e) => handleNodeKeyDown(e, node)}
            >
              <rect x={-68} y={-23} width={136} height={46} rx={4} />
              <text x={0} y={-2} textAnchor="middle" className="wod-relmap-node-title">{shortText(node.label, 18)}</text>
              <text x={0} y={14} textAnchor="middle" className="wod-relmap-node-kind">{shortText(t(`wod.relMap.kind.${node.kind}`), 20)}</text>
            </g>
          );
        })}
      </svg>
      <div role="region" aria-label={t('wod.relMap.legendAria')} className="wod-relmap-legend">
        {TONES.map((tone) => (
          <span key={tone} className="wod-relmap-legend-item">
            <svg width="28" height="10" aria-hidden="true">
              {tone === 'hostile' ? (
                <>
                  <line x1="0" y1="3" x2="28" y2="3" className="wod-relmap-edge wod-relmap-edge-hostile" />
                  <line x1="0" y1="7" x2="28" y2="7" className="wod-relmap-edge wod-relmap-edge-hostile" />
                </>
              ) : (
                <line x1="0" y1="5" x2="28" y2="5" strokeDasharray={EDGE_DASH[tone]} className={`wod-relmap-edge wod-relmap-edge-${tone}`} />
              )}
            </svg>
            <span>{t(`wod.relMap.tone.${tone}`)}</span>
          </span>
        ))}
      </div>
    </div>
  );
};
