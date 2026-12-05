import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { TranslateFn } from '../../core/i18n';
import type { CampaignRelationshipMapRecord, createOnlineCampaignService } from '../../core/online/onlineCampaignService';
import type { CampaignSheetRecord } from '../../core/online/types';
import type { RelationshipEdge, RelationshipEdgeTone, RelationshipMapData, RelationshipNode, RelationshipNodeKind } from '../../core/sheetTypes';
import { clampNodeCoords, computeRadialNodePosition, pruneOrphanEdges, RELATIONSHIP_MAX_EDGES, RELATIONSHIP_MAX_NODES, RELATIONSHIP_PC_CENTER } from '../../core/wodRelationshipMap';
import { RelationshipEditorForm, type RelMapEditorTarget, WodRelationshipList } from '../wod/WodRelationshipList';
import { WodRelationshipSvgCanvas } from '../wod/WodRelationshipSvgCanvas';

export interface CampaignRelationshipMapPanelProps {
  campaignId: string; campaignSystemId: string; sheets: CampaignSheetRecord[];
  service: ReturnType<typeof createOnlineCampaignService>; t: TranslateFn; onFlash?: (msg: string) => void;
}

const EMPTY_MAP: RelationshipMapData = { nodes: [], edges: [] };
const makeId = (prefix: string) => `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
const resolveDefaultMode = (): 'graph' | 'list' => (
  (typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'eink')
  || (typeof window !== 'undefined' && (window.innerWidth < 768 || window.matchMedia?.('(max-width: 767px)').matches))
) ? 'list' : 'graph';

export function seedPartyNodes(current: RelationshipMapData, sheets: CampaignSheetRecord[], campaignSystemId: string): { next: RelationshipMapData; added: number } {
  const base = pruneOrphanEdges(current);
  const nodes = base.nodes.slice(0, RELATIONSHIP_MAX_NODES);
  const seenLabels = new Set(nodes.map((n) => n.label.trim().toLowerCase()));
  const usedIds = new Set(nodes.map((n) => n.id));
  const kind: RelationshipNodeKind = campaignSystemId === 'wod' ? 'coterie' : 'pc';
  const pending: Array<{ id: string; label: string; role?: string }> = [];
  for (const s of sheets) {
    if (s.isSecret || nodes.length + pending.length >= RELATIONSHIP_MAX_NODES) continue;
    const label = typeof s.payload.characterName === 'string' ? s.payload.characterName.trim().slice(0, 80) : '';
    const norm = label.toLowerCase();
    if (!label || seenLabels.has(norm)) continue;
    seenLabels.add(norm);
    const stem = `party_${s.sheetId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32)}`;
    let id = stem;
    for (let seq = 2; usedIds.has(id); seq += 1) id = `${stem}_${seq}`;
    usedIds.add(id);
    const role = typeof s.payload.systemName === 'string' && s.payload.systemName.trim() ? s.payload.systemName.trim().slice(0, 80) : undefined;
    pending.push({ id, label, ...(role ? { role } : {}) });
  }
  const occupied = new Set(nodes.map((n) => `${Math.round(n.x)},${Math.round(n.y)}`));
  const total = Math.max(1, nodes.length + pending.length);
  for (const cand of pending) {
    let pos = nodes.length === 0 && pending.length === 1 ? RELATIONSHIP_PC_CENTER : computeRadialNodePosition(nodes.length, total);
    for (let off = 0; off < total && occupied.has(`${pos.x},${pos.y}`); off += 1) pos = computeRadialNodePosition(nodes.length + off, total);
    occupied.add(`${pos.x},${pos.y}`);
    nodes.push({ id: cand.id, label: cand.label, kind, ...(cand.role ? { role: cand.role } : {}), ...pos });
  }
  return { next: pruneOrphanEdges({ nodes, edges: base.edges }), added: pending.length };
}

export const CampaignRelationshipMapPanel: React.FC<CampaignRelationshipMapPanelProps> = ({ campaignId, campaignSystemId, sheets, service, t, onFlash }) => {
  const [mapData, setMapData] = useState<RelationshipMapData>(EMPTY_MAP);
  const [revision, setRevision] = useState<number | undefined>(undefined), [conflictRev, setConflictRev] = useState<number | null>(null);
  const [busy, setBusy] = useState(false), [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'graph' | 'list'>(resolveDefaultMode), [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [editor, setEditor] = useState<RelMapEditorTarget | null>(null);
  const revRef = useRef<number | undefined>(undefined), conflictRef = useRef<number | null>(null);
  const busyRef = useRef(false), campaignRef = useRef(campaignId), mountedRef = useRef(true);
  revRef.current = revision; conflictRef.current = conflictRev; campaignRef.current = campaignId;

  const isCurrent = useCallback((id: string) => mountedRef.current && campaignRef.current === id, []);
  const setLocked = useCallback((v: boolean) => { busyRef.current = v; setBusy(v); }, []);
  const applyRecord = useCallback((rec: CampaignRelationshipMapRecord | null, clearConflict = true) => {
    const next = rec ? pruneOrphanEdges(rec.payload) : EMPTY_MAP;
    revRef.current = rec?.revision; setMapData(next); setRevision(rec?.revision);
    if (clearConflict) { conflictRef.current = null; setConflictRev(null); }
    setSelectedNodeId((prev) => (prev && next.nodes.some((n) => n.id === prev) ? prev : null));
  }, []);

  const pullLatest = useCallback(async () => {
    const targetId = campaignId; setLocked(true);
    try {
      const res = await service.pullCampaignRelationshipMap(targetId);
      if (!isCurrent(targetId)) return;
      if (!res.ok) { if (!res.offline) setErrorMsg(res.error); return; }
      applyRecord(res.data, true); setErrorMsg(null); setEditor(null);
    } catch (err) { if (isCurrent(targetId)) setErrorMsg(err instanceof Error ? err.message : String(err)); }
    finally { if (isCurrent(targetId)) setLocked(false); }
  }, [applyRecord, campaignId, isCurrent, service, setLocked]);

  useEffect(() => {
    mountedRef.current = true;
    applyRecord(null, true); setErrorMsg(null); setEditor(null); setLocked(false);
    void pullLatest();
    const sub = service.subscribeToCampaignRelationshipMap?.(campaignId, (record) => {
      if (!isCurrent(campaignId)) return;
      if (!record) { applyRecord(null, true); setEditor(null); return; }
      if (conflictRef.current !== null) { conflictRef.current = record.revision; setConflictRev(record.revision); return; }
      applyRecord(record, false);
    }, () => { if (isCurrent(campaignId)) setErrorMsg(t('online.relMap.realtimeRejected')); });
    return () => { mountedRef.current = false; if (sub?.ok) void sub.data.unsubscribe(); };
  }, [applyRecord, campaignId, isCurrent, pullLatest, service, setLocked, t]);

  const commitMap = async (next: RelationshipMapData): Promise<boolean> => {
    if (busyRef.current || conflictRef.current !== null) return false;
    const prevMap = mapData, cleaned = pruneOrphanEdges(next), targetId = campaignId;
    setMapData(cleaned); setLocked(true); setErrorMsg(null);
    try {
      const res = await service.pushCampaignRelationshipMap({ campaignId: targetId, payload: cleaned, expectedRevision: revRef.current });
      if (!isCurrent(targetId)) return false;
      if (res.ok) { applyRecord(res.record, true); return true; }
      if (res.conflict) { const rev = res.latestRevision ?? 0; conflictRef.current = rev; setConflictRev(rev); }
      else { setMapData(prevMap); setErrorMsg(res.error); }
      return false;
    } catch (err) {
      if (isCurrent(targetId)) { setMapData(prevMap); setErrorMsg(err instanceof Error ? err.message : String(err)); }
      return false;
    } finally { if (isCurrent(targetId)) setLocked(false); }
  };

  const { nodes, edges } = mapData;
  const locked = busy || conflictRev !== null, nodeLimitReached = locked || nodes.length >= RELATIONSHIP_MAX_NODES;
  const cannotAddEdge = locked || nodes.length < 2 || edges.length >= RELATIONSHIP_MAX_EDGES;
  const selectedNode = nodes.find((n) => n.id === selectedNodeId) ?? null;

  const handleSeedParty = async () => {
    if (locked) return;
    const { next, added } = seedPartyNodes(mapData, sheets, campaignSystemId);
    if (added === 0) { onFlash?.(t('online.relMap.seedNoNewFlash')); return; }
    if (await commitMap(next)) onFlash?.(t('online.relMap.seededFlash', { count: added }));
  };
  const handleDeleteNode = (id: string) => {
    if (locked) return;
    if (selectedNodeId === id) setSelectedNodeId(null);
    if (editor?.kind === 'edge' || (editor?.kind === 'node' && editor.existing?.id === id)) setEditor(null);
    void commitMap({ nodes: nodes.filter((n) => n.id !== id), edges: edges.filter((e) => e.sourceId !== id && e.targetId !== id) });
  };
  const handleDeleteEdge = (id: string) => {
    if (locked) return;
    if (editor?.kind === 'edge' && editor.existing?.id === id) setEditor(null);
    void commitMap({ nodes, edges: edges.filter((e) => e.id !== id) });
  };
  const handleSaveNode = (draft: { id?: string; label: string; kind: RelationshipNodeKind; role: string; notes: string }) => {
    if (locked) return;
    const existing = draft.id ? nodes.find((n) => n.id === draft.id) : undefined;
    if (!existing && nodes.length >= RELATIONSHIP_MAX_NODES) return;
    const pos = existing ? { x: existing.x, y: existing.y } : draft.kind === 'pc' && !nodes.some((n) => n.kind === 'pc') ? RELATIONSHIP_PC_CENTER : computeRadialNodePosition(nodes.length, Math.max(1, nodes.length + 1));
    const id = existing?.id ?? makeId('rel');
    const node: RelationshipNode = { id, label: draft.label.slice(0, 80), kind: draft.kind, ...pos, ...(draft.role ? { role: draft.role.slice(0, 80) } : {}), ...(draft.notes ? { notes: draft.notes.slice(0, 300) } : {}) };
    setSelectedNodeId(id); setEditor(null);
    void commitMap({ nodes: existing ? nodes.map((n) => (n.id === id ? node : n)) : [...nodes, node], edges });
  };
  const handleSaveEdge = (draft: { id?: string; sourceId: string; targetId: string; label: string; tone: RelationshipEdgeTone; directional: boolean }) => {
    if (locked) return;
    const existing = draft.id ? edges.find((e) => e.id === draft.id) : undefined;
    if (!existing && edges.length >= RELATIONSHIP_MAX_EDGES) return;
    const id = existing?.id ?? makeId('rel_edge');
    const edge: RelationshipEdge = { ...draft, id, label: draft.label.slice(0, 60) };
    setEditor(null);
    void commitMap({ nodes, edges: existing ? edges.map((e) => (e.id === id ? edge : e)) : [...edges, edge] });
  };
  const statusText = busy ? t('online.relMap.syncing') : revision ? t('online.relMap.syncedRev', { rev: revision }) : t('online.relMap.unsaved');

  return (
    <div className="space-y-3" data-testid="campaign-relmap-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="online-section-title">{t('online.relMap.title')}</h3>
          <span role="status" className="online-pill" data-testid="campaign-relmap-status">{statusText}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="online-btn online-btn--primary" aria-disabled={locked || undefined} data-testid="campaign-relmap-seed-btn" onClick={() => void handleSeedParty()}>{t('online.relMap.seedPartyBtn')}</button>
          <button type="button" className="online-btn online-btn--secondary" aria-disabled={nodeLimitReached || undefined} data-testid="campaign-relmap-add-node-btn" onClick={() => { if (!nodeLimitReached) setEditor({ kind: 'node' }); }}>{t('wod.relMap.addNodeBtn')}</button>
          <button type="button" className="online-btn online-btn--secondary" aria-disabled={cannotAddEdge || undefined} data-testid="campaign-relmap-add-edge-btn" onClick={() => { if (!cannotAddEdge) setEditor({ kind: 'edge' }); }}>{t('wod.relMap.addEdgeBtn')}</button>
          <div role="group" aria-label={t('wod.relMap.modeGroupAria')} className="inline-flex border-[length:var(--border-width)] border-[var(--border-color)] rounded-[var(--radius-pill)] overflow-hidden">
            <button type="button" aria-pressed={viewMode === 'graph'} onClick={() => setViewMode('graph')} data-testid="campaign-relmap-mode-graph" className={`wod-relmap-mode-btn${viewMode === 'graph' ? ' is-active' : ''}`}>{t('wod.relMap.modeGraph')}</button>
            <button type="button" aria-pressed={viewMode === 'list'} onClick={() => setViewMode('list')} data-testid="campaign-relmap-mode-list" className={`wod-relmap-mode-btn${viewMode === 'list' ? ' is-active' : ''}`}>{t('wod.relMap.modeList')}</button>
          </div>
        </div>
      </div>
      {conflictRev !== null && <div role="alert" data-testid="campaign-relmap-conflict" className="online-alert flex flex-wrap items-center justify-between gap-2">
        <span>{t('online.relMap.conflictNotice', { remote: conflictRev })}</span>
        <button type="button" className="online-btn online-btn--secondary" data-testid="campaign-relmap-reload-btn" onClick={() => void pullLatest()}>{t('online.relMap.reloadLatestBtn')}</button>
      </div>}
      {errorMsg && <p role="alert" className="online-alert">{errorMsg}</p>}
      {editor && <RelationshipEditorForm key={editor.kind === 'node' ? `n-${editor.existing?.id ?? 'new'}` : `e-${editor.existing?.id ?? 'new'}`} target={editor} nodes={nodes} t={t} onSaveNode={handleSaveNode} onSaveEdge={handleSaveEdge}
        onDelete={editor.existing ? () => (editor.kind === 'node' ? handleDeleteNode(editor.existing!.id) : handleDeleteEdge(editor.existing!.id)) : undefined} onCancel={() => setEditor(null)} />}
      {viewMode === 'graph' ? (
        <div className="space-y-3">
          <WodRelationshipSvgCanvas nodes={nodes} edges={edges} selectedNodeId={selectedNodeId} t={t} onSelectNode={setSelectedNodeId}
            onMoveNode={(id, x, y) => { if (!locked) { const pos = clampNodeCoords(x, y); void commitMap({ nodes: nodes.map((n) => (n.id === id ? { ...n, ...pos } : n)), edges }); } }}
            onEditEdge={(edge) => { if (!locked) setEditor({ kind: 'edge', existing: edge }); }} />
          {selectedNode && !editor && <aside className="online-sheet-row" data-testid="campaign-relmap-inspector">
            <span className="font-mono-tech text-xs font-bold text-[var(--ink-primary)]">{selectedNode.label} · {t(`wod.relMap.kind.${selectedNode.kind}`)}</span>
            <div className="flex flex-wrap gap-1.5">
              <button type="button" className="online-btn online-btn--secondary" aria-label={`${t('wod.relMap.editBtn')} ${selectedNode.label}`} aria-disabled={locked || undefined} onClick={() => { if (!locked) setEditor({ kind: 'node', existing: selectedNode }); }}>{t('wod.relMap.editBtn')}</button>
              <button type="button" className="online-btn online-btn--secondary" aria-label={`${t('wod.relMap.deleteBtn')} ${selectedNode.label}`} aria-disabled={locked || undefined} onClick={() => handleDeleteNode(selectedNode.id)}>{t('wod.relMap.deleteBtn')}</button>
            </div>
          </aside>}
        </div>
      ) : <WodRelationshipList nodes={nodes} edges={edges} t={t} onEditNode={(node) => { if (!locked) setEditor({ kind: 'node', existing: node }); }} onDeleteNode={handleDeleteNode}
        onEditEdge={(edge) => { if (!locked) setEditor({ kind: 'edge', existing: edge }); }} onDeleteEdge={handleDeleteEdge} />}
    </div>
  );
};
