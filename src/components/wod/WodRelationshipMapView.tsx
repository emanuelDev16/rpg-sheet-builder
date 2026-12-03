import React, { useEffect, useState } from 'react';
import type { TranslateFn } from '../../core/i18n';
import {
  type CharacterSheetState, computeRadialNodePosition, mergeSeededRelationshipMap, moveRelationshipNode,
  RELATIONSHIP_MAX_EDGES, RELATIONSHIP_MAX_NODES, RELATIONSHIP_PC_CENTER,
  type RelationshipEdge, type RelationshipEdgeTone, type RelationshipNode, type RelationshipNodeKind,
  removeRelationshipEdge, removeRelationshipNode, upsertRelationshipEdge, upsertRelationshipNode,
} from '../../core/sheetModel';
import type { ThemeMode } from '../../utils/theme';
import { RelationshipEditorForm, type RelMapEditorTarget, WodRelationshipList } from './WodRelationshipList';
import { WodRelationshipSvgCanvas } from './WodRelationshipSvgCanvas';

export interface WodRelationshipMapViewProps {
  sheet: CharacterSheetState;
  theme?: ThemeMode;
  t: TranslateFn;
  onUpdateSheet: (updater: (prev: CharacterSheetState) => CharacterSheetState) => void;
  onBackToSheet: () => void;
  onFlash?: (msg: string) => void;
}

function resolveDefaultMode(theme?: ThemeMode): 'graph' | 'list' {
  if (theme === 'eink') return 'list';
  if (typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'eink') return 'list';
  if (typeof window !== 'undefined' && (window.innerWidth < 768 || window.matchMedia?.('(max-width: 767px)').matches)) return 'list';
  return 'graph';
}

export const WodRelationshipMapView: React.FC<WodRelationshipMapViewProps> = ({
  sheet, theme, t, onUpdateSheet, onBackToSheet, onFlash,
}) => {
  const nodes = sheet.relationshipMap?.nodes ?? [];
  const edges = sheet.relationshipMap?.edges ?? [];
  const [viewMode, setViewMode] = useState<'graph' | 'list'>(() => resolveDefaultMode(theme));
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [editor, setEditor] = useState<RelMapEditorTarget | null>(null);

  useEffect(() => { if (theme === 'eink') setViewMode('list'); }, [theme]);

  const selectedNode = nodes.find((n) => n.id === selectedNodeId) ?? null;
  const nodeLimitReached = nodes.length >= RELATIONSHIP_MAX_NODES;
  const cannotAddEdge = nodes.length < 2 || edges.length >= RELATIONSHIP_MAX_EDGES;
  const nameById = new Map(nodes.map((n) => [n.id, n.label]));

  const handleSeed = () => {
    onUpdateSheet((prev) => mergeSeededRelationshipMap(prev));
    onFlash?.(t('wod.relMap.seededFlash'));
  };
  const handleDeleteNode = (id: string) => {
    onUpdateSheet((prev) => removeRelationshipNode(prev, id));
    if (selectedNodeId === id) setSelectedNodeId(null);
    if (editor?.kind === 'edge' || (editor?.kind === 'node' && editor.existing?.id === id)) setEditor(null);
  };
  const handleDeleteEdge = (id: string) => {
    onUpdateSheet((prev) => removeRelationshipEdge(prev, id));
    if (editor?.kind === 'edge' && editor.existing?.id === id) setEditor(null);
  };
  const handleSaveNode = (draft: { id?: string; label: string; kind: RelationshipNodeKind; role: string; notes: string }) => {
    const existing = draft.id ? nodes.find((n) => n.id === draft.id) : undefined;
    const pos = existing
      ? { x: existing.x, y: existing.y }
      : draft.kind === 'pc' && !nodes.some((n) => n.kind === 'pc')
        ? RELATIONSHIP_PC_CENTER
        : computeRadialNodePosition(nodes.length, Math.max(1, nodes.length + 1));
    const id = existing?.id ?? `rel_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    onUpdateSheet((prev) => upsertRelationshipNode(prev, {
      id, label: draft.label, kind: draft.kind,
      ...(draft.role ? { role: draft.role } : {}), ...(draft.notes ? { notes: draft.notes } : {}), ...pos,
    }));
    setSelectedNodeId(id);
    setEditor(null);
  };
  const handleSaveEdge = (draft: { id?: string; sourceId: string; targetId: string; label: string; tone: RelationshipEdgeTone; directional: boolean }) => {
    const id = draft.id ?? `rel_edge_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    onUpdateSheet((prev) => upsertRelationshipEdge(prev, { ...draft, id }));
    setEditor(null);
  };

  return (
    <section className="wod-relmap-root flex flex-col gap-4" aria-label={t('wod.relMap.title')} data-testid="wod-relmap-view">
      <div className="wod-relmap-toolbar bento-card p-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <button type="button" onClick={onBackToSheet} data-testid="relmap-back-btn" className="wod-relmap-btn">{t('wod.relMap.backBtn')}</button>
          <div>
            <h2 className="font-mono-tech text-sm font-bold uppercase tracking-wider text-[var(--ink-primary)]">{t('wod.relMap.title')}</h2>
            <p className="font-mono-tech text-[10px] uppercase text-[var(--ink-muted)]">{t('wod.relMap.subtitle', { nodes: nodes.length, edges: edges.length })}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={handleSeed} data-testid="relmap-seed-btn" className="wod-relmap-btn is-primary">{t('wod.relMap.seedBtn')}</button>
          <button type="button" aria-disabled={nodeLimitReached} onClick={() => { if (!nodeLimitReached) setEditor({ kind: 'node' }); }} data-testid="relmap-add-node-btn" className="wod-relmap-btn">{t('wod.relMap.addNodeBtn')}</button>
          <button type="button" aria-disabled={cannotAddEdge} onClick={() => { if (!cannotAddEdge) setEditor({ kind: 'edge' }); }} data-testid="relmap-add-edge-btn" className="wod-relmap-btn">{t('wod.relMap.addEdgeBtn')}</button>
          <div role="group" aria-label={t('wod.relMap.modeGroupAria')} className="inline-flex border-[length:var(--border-width)] border-[var(--border-color)] rounded-[var(--radius-pill)] overflow-hidden">
            <button type="button" aria-pressed={viewMode === 'graph'} onClick={() => setViewMode('graph')} data-testid="relmap-mode-graph" className={`wod-relmap-mode-btn${viewMode === 'graph' ? ' is-active' : ''}`}>{t('wod.relMap.modeGraph')}</button>
            <button type="button" aria-pressed={viewMode === 'list'} onClick={() => setViewMode('list')} data-testid="relmap-mode-list" className={`wod-relmap-mode-btn${viewMode === 'list' ? ' is-active' : ''}`}>{t('wod.relMap.modeList')}</button>
          </div>
        </div>
      </div>

      {editor && (
        <RelationshipEditorForm
          key={editor.kind === 'node' ? `n-${editor.existing?.id ?? 'new'}` : `e-${editor.existing?.id ?? 'new'}`}
          target={editor} nodes={nodes} t={t}
          onSaveNode={handleSaveNode} onSaveEdge={handleSaveEdge}
          onDelete={editor.existing ? () => (editor.kind === 'node' ? handleDeleteNode(editor.existing!.id) : handleDeleteEdge(editor.existing!.id)) : undefined}
          onCancel={() => setEditor(null)}
        />
      )}

      {viewMode === 'graph' ? (
        <div className="flex flex-col gap-4">
          <WodRelationshipSvgCanvas
            nodes={nodes} edges={edges} selectedNodeId={selectedNodeId} t={t}
            onSelectNode={setSelectedNodeId}
            onMoveNode={(id, x, y) => onUpdateSheet((prev) => moveRelationshipNode(prev, id, x, y))}
            onEditEdge={(edge) => setEditor({ kind: 'edge', existing: edge })}
          />
          {selectedNode && !editor && (
            <aside className="bento-card p-3 flex flex-wrap items-start justify-between gap-3" data-testid="relmap-inspector">
              <div className="min-w-0 flex-1">
                <span className="font-mono-tech text-[10px] font-bold uppercase text-[var(--ink-muted)]">{t('wod.relMap.inspectorHeading')}</span>
                <div className="font-mono-tech text-sm font-bold text-[var(--ink-primary)]">{selectedNode.label} · {t(`wod.relMap.kind.${selectedNode.kind}`)}</div>
                {selectedNode.role && <div className="font-ui text-xs text-[var(--ink-secondary)]">{selectedNode.role}</div>}
                {selectedNode.notes && <div className="font-ui text-xs text-[var(--ink-muted)] mt-0.5">{selectedNode.notes}</div>}
                {edges.filter((e) => e.sourceId === selectedNode.id || e.targetId === selectedNode.id).map((e) => (
                  <div key={e.id} className="font-mono-tech text-[11px] text-[var(--ink-secondary)] mt-1">{nameById.get(e.sourceId)} → {nameById.get(e.targetId)}: {e.label}</div>
                ))}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button type="button" onClick={() => setEditor({ kind: 'node', existing: selectedNode })} aria-label={`${t('wod.relMap.editBtn')} ${selectedNode.label}`} className="wod-relmap-btn">{t('wod.relMap.editBtn')}</button>
                <button type="button" onClick={() => handleDeleteNode(selectedNode.id)} aria-label={`${t('wod.relMap.deleteBtn')} ${selectedNode.label}`} data-testid="relmap-inspector-delete" className="wod-relmap-btn is-danger">{t('wod.relMap.deleteBtn')}</button>
              </div>
            </aside>
          )}
        </div>
      ) : (
        <WodRelationshipList
          nodes={nodes} edges={edges} t={t}
          onEditNode={(node) => setEditor({ kind: 'node', existing: node })} onDeleteNode={handleDeleteNode}
          onEditEdge={(edge) => setEditor({ kind: 'edge', existing: edge })} onDeleteEdge={handleDeleteEdge}
        />
      )}
    </section>
  );
};

export default WodRelationshipMapView;
