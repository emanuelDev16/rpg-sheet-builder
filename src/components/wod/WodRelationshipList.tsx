import React, { useState } from 'react';
import type { TranslateFn } from '../../core/i18n';
import type { RelationshipEdge, RelationshipEdgeTone, RelationshipNode, RelationshipNodeKind } from '../../core/sheetModel';

export const REL_NODE_KINDS: RelationshipNodeKind[] = ['pc', 'sire', 'touchstone', 'coterie', 'ally', 'contact', 'mawla', 'rival', 'other'];
export const REL_EDGE_TONES: RelationshipEdgeTone[] = ['bond', 'neutral', 'strain', 'hostile'];
const TONE_GLYPH: Record<RelationshipEdgeTone, string> = { bond: '━━', neutral: '╌╌', strain: '···', hostile: '══' };

interface WodRelationshipListProps {
  nodes: RelationshipNode[];
  edges: RelationshipEdge[];
  t: TranslateFn;
  onEditNode: (node: RelationshipNode) => void;
  onDeleteNode: (id: string) => void;
  onEditEdge: (edge: RelationshipEdge) => void;
  onDeleteEdge: (id: string) => void;
}

export const WodRelationshipList: React.FC<WodRelationshipListProps> = ({ nodes, edges, t, onEditNode, onDeleteNode, onEditEdge, onDeleteEdge }) => {
  const nameById = new Map(nodes.map((n) => [n.id, n.label]));
  if (nodes.length === 0) {
    return (
      <div className="wod-relmap-empty bento-card p-6 text-center">
        <p className="font-mono-tech text-xs font-bold uppercase text-[var(--ink-primary)]">{t('wod.relMap.emptyTitle')}</p>
        <p className="font-ui text-xs text-[var(--ink-muted)] mt-1">{t('wod.relMap.emptyHint')}</p>
      </div>
    );
  }
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4" data-testid="relmap-list-view">
      <section className="bento-card wod-relmap-list-card">
        <div className="bento-card-header">
          <h3 className="font-mono-tech text-xs font-bold uppercase tracking-wider">{t('wod.relMap.nodesHeading', { count: nodes.length })}</h3>
        </div>
        <div className="bento-card-body flex flex-col gap-3">
          {REL_NODE_KINDS.map((kind) => {
            const group = nodes.filter((n) => n.kind === kind);
            if (group.length === 0) return null;
            return (
              <div key={kind} className="flex flex-col gap-1.5">
                <span className="font-mono-tech text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">{t(`wod.relMap.kind.${kind}`)} ({group.length})</span>
                <ul className="flex flex-col gap-1.5">
                  {group.map((node) => (
                    <li key={node.id} className="wod-relmap-list-row" data-testid={`relmap-list-node-${node.id}`}>
                      <div className="min-w-0 flex-1">
                        <div className="font-mono-tech text-xs font-bold text-[var(--ink-primary)] break-words">{node.label}</div>
                        {node.role && <div className="font-ui text-[11px] text-[var(--ink-secondary)]">{node.role}</div>}
                        {node.notes && <div className="font-ui text-[11px] text-[var(--ink-muted)]">{node.notes}</div>}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button type="button" onClick={() => onEditNode(node)} aria-label={`${t('wod.relMap.editBtn')} ${node.label}`} className="wod-relmap-btn">{t('wod.relMap.editBtn')}</button>
                        <button type="button" onClick={() => onDeleteNode(node.id)} aria-label={`${t('wod.relMap.deleteBtn')} ${node.label}`} data-testid={`relmap-delete-node-${node.id}`} className="wod-relmap-btn is-danger">{t('wod.relMap.deleteBtn')}</button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </section>

      <section className="bento-card wod-relmap-list-card">
        <div className="bento-card-header">
          <h3 className="font-mono-tech text-xs font-bold uppercase tracking-wider">{t('wod.relMap.edgesHeading', { count: edges.length })}</h3>
        </div>
        <div className="bento-card-body flex flex-col gap-2">
          {edges.length === 0 ? <p className="font-ui text-xs text-[var(--ink-muted)]">{t('wod.relMap.noEdges')}</p> : (
            <ul className="flex flex-col gap-1.5">
              {edges.map((edge) => {
                const pair = `${nameById.get(edge.sourceId) ?? edge.sourceId} ${edge.directional ? '→' : '↔'} ${nameById.get(edge.targetId) ?? edge.targetId}`;
                return (
                  <li key={edge.id} className="wod-relmap-list-row" data-testid={`relmap-list-edge-${edge.id}`}>
                    <div className="min-w-0 flex-1">
                      <div className="font-mono-tech text-xs font-bold text-[var(--ink-primary)] break-words"><span aria-hidden="true" className="mr-1.5">{TONE_GLYPH[edge.tone]}</span>{edge.label}</div>
                      <div className="font-ui text-[11px] text-[var(--ink-secondary)]">{pair} · {t(`wod.relMap.tone.${edge.tone}`)}</div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button type="button" onClick={() => onEditEdge(edge)} aria-label={`${t('wod.relMap.editBtn')} ${edge.label}`} className="wod-relmap-btn">{t('wod.relMap.editBtn')}</button>
                      <button type="button" onClick={() => onDeleteEdge(edge.id)} aria-label={`${t('wod.relMap.deleteBtn')} ${edge.label}`} data-testid={`relmap-delete-edge-${edge.id}`} className="wod-relmap-btn is-danger">{t('wod.relMap.deleteBtn')}</button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
};

export type RelMapEditorTarget = { kind: 'node'; existing?: RelationshipNode } | { kind: 'edge'; existing?: RelationshipEdge };

export const RelationshipEditorForm: React.FC<{
  target: RelMapEditorTarget;
  nodes: RelationshipNode[];
  t: TranslateFn;
  onSaveNode: (draft: { id?: string; label: string; kind: RelationshipNodeKind; role: string; notes: string }) => void;
  onSaveEdge: (draft: { id?: string; sourceId: string; targetId: string; label: string; tone: RelationshipEdgeTone; directional: boolean }) => void;
  onDelete?: () => void;
  onCancel: () => void;
}> = ({ target, nodes, t, onSaveNode, onSaveEdge, onDelete, onCancel }) => {
  const exNode = target.kind === 'node' ? target.existing : undefined;
  const exEdge = target.kind === 'edge' ? target.existing : undefined;
  const [label, setLabel] = useState(exNode?.label ?? exEdge?.label ?? '');
  const [nodeKind, setNodeKind] = useState<RelationshipNodeKind>(exNode?.kind ?? 'ally');
  const [role, setRole] = useState(exNode?.role ?? '');
  const [notes, setNotes] = useState(exNode?.notes ?? '');
  const [sourceId, setSourceId] = useState(exEdge?.sourceId ?? nodes[0]?.id ?? '');
  const [targetId, setTargetId] = useState(exEdge?.targetId ?? nodes[1]?.id ?? nodes[0]?.id ?? '');
  const [tone, setTone] = useState<RelationshipEdgeTone>(exEdge?.tone ?? 'neutral');
  const [directional, setDirectional] = useState(Boolean(exEdge?.directional));
  const submit = () => {
    if (!label.trim()) return;
    if (target.kind === 'node') onSaveNode({ id: exNode?.id, label: label.trim(), kind: nodeKind, role: role.trim(), notes: notes.trim() });
    else if (sourceId && targetId) onSaveEdge({ id: exEdge?.id, sourceId, targetId, label: label.trim(), tone, directional });
  };
  const onEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter') { e.preventDefault(); submit(); }
  };
  return (
    <div className="bento-card p-4 flex flex-col gap-3" data-testid={target.kind === 'node' ? 'relmap-node-form' : 'relmap-edge-form'}>
      <h3 className="font-mono-tech text-xs font-bold uppercase tracking-wider">
        {t(target.kind === 'node' ? (exNode ? 'wod.relMap.nodeFormEdit' : 'wod.relMap.nodeFormAdd') : (exEdge ? 'wod.relMap.edgeFormEdit' : 'wod.relMap.edgeFormAdd'))}
      </h3>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="flex flex-col gap-1 font-mono-tech text-[11px] font-bold uppercase">
          <span>{t(target.kind === 'node' ? 'wod.relMap.fieldLabel' : 'wod.relMap.fieldEdgeLabel')}</span>
          <input type="text" maxLength={target.kind === 'node' ? 80 : 60} value={label} onChange={(e) => setLabel(e.target.value)} onKeyDown={onEnter} className="cyber-input mobile-touch-input px-2.5 py-1.5 text-xs" />
        </label>
        {target.kind === 'node' ? (
          <>
            <label className="flex flex-col gap-1 font-mono-tech text-[11px] font-bold uppercase"><span>{t('wod.relMap.fieldKind')}</span>
              <select value={nodeKind} onChange={(e) => setNodeKind(e.target.value as RelationshipNodeKind)} className="cyber-input mobile-touch-input px-2.5 py-1.5 text-xs">
                {REL_NODE_KINDS.map((k) => <option key={k} value={k}>{t(`wod.relMap.kind.${k}`)}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 font-mono-tech text-[11px] font-bold uppercase"><span>{t('wod.relMap.fieldRole')}</span>
              <input type="text" maxLength={80} value={role} onChange={(e) => setRole(e.target.value)} onKeyDown={onEnter} className="cyber-input mobile-touch-input px-2.5 py-1.5 text-xs" />
            </label>
            <label className="flex flex-col gap-1 font-mono-tech text-[11px] font-bold uppercase"><span>{t('wod.relMap.fieldNotes')}</span>
              <input type="text" maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} onKeyDown={onEnter} className="cyber-input mobile-touch-input px-2.5 py-1.5 text-xs" />
            </label>
          </>
        ) : (
          <>
            <label className="flex flex-col gap-1 font-mono-tech text-[11px] font-bold uppercase"><span>{t('wod.relMap.fieldTone')}</span>
              <select value={tone} onChange={(e) => setTone(e.target.value as RelationshipEdgeTone)} className="cyber-input mobile-touch-input px-2.5 py-1.5 text-xs">
                {REL_EDGE_TONES.map((tn) => <option key={tn} value={tn}>{t(`wod.relMap.tone.${tn}`)}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 font-mono-tech text-[11px] font-bold uppercase"><span>{t('wod.relMap.fieldSource')}</span>
              <select value={sourceId} onChange={(e) => setSourceId(e.target.value)} className="cyber-input mobile-touch-input px-2.5 py-1.5 text-xs">
                {nodes.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-1 font-mono-tech text-[11px] font-bold uppercase"><span>{t('wod.relMap.fieldTarget')}</span>
              <select value={targetId} onChange={(e) => setTargetId(e.target.value)} className="cyber-input mobile-touch-input px-2.5 py-1.5 text-xs">
                {nodes.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2 font-mono-tech text-[11px] font-bold uppercase min-h-[36px]">
              <input type="checkbox" checked={directional} onChange={(e) => setDirectional(e.target.checked)} className="w-4 h-4" />
              <span>{t('wod.relMap.fieldDirectional')}</span>
            </label>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2">
        {onDelete && <button type="button" onClick={onDelete} data-testid={target.kind === 'node' ? 'relmap-node-delete' : 'relmap-edge-delete'} className="wod-relmap-btn is-danger mr-auto">{t('wod.relMap.deleteBtn')}</button>}
        <button type="button" onClick={onCancel} className="wod-relmap-btn">{t('wod.relMap.cancelBtn')}</button>
        <button type="button" onClick={submit} data-testid={target.kind === 'node' ? 'relmap-node-save' : 'relmap-edge-save'} className="wod-relmap-btn is-primary">{t('wod.relMap.saveBtn')}</button>
      </div>
    </div>
  );
};
