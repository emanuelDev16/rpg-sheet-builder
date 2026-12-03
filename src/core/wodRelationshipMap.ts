import type {
  CharacterSheetState,
  RelationshipEdge,
  RelationshipEdgeTone,
  RelationshipMapData,
  RelationshipNode,
  RelationshipNodeKind,
  SheetField,
} from './sheetTypes.ts';

export const RELATIONSHIP_MAP_WIDTH = 1000;
export const RELATIONSHIP_MAP_HEIGHT = 700;
export const RELATIONSHIP_MAX_NODES = 40;
export const RELATIONSHIP_MAX_EDGES = 80;
export const RELATIONSHIP_PC_CENTER = Object.freeze({ x: 500, y: 350 });

interface SeedCandidate {
  idPrefix: string;
  label: string;
  kind: RelationshipNodeKind;
  role?: string;
  notes?: string;
  edge: { fromPc: boolean; label: string; tone: RelationshipEdgeTone; directional: boolean };
}

/** Clamps coordinates into SVG canvas `[0..1000, 0..700]`, defaulting non-finite values to center. */
export function clampNodeCoords(x: number, y: number): { x: number; y: number } {
  const safeX = Number.isFinite(x) ? Math.min(RELATIONSHIP_MAP_WIDTH, Math.max(0, x)) : RELATIONSHIP_PC_CENTER.x;
  const safeY = Number.isFinite(y) ? Math.min(RELATIONSHIP_MAP_HEIGHT, Math.max(0, y)) : RELATIONSHIP_PC_CENTER.y;
  return { x: safeX === 0 ? 0 : safeX, y: safeY === 0 ? 0 : safeY };
}

/** Deterministic elliptical layout inside `(100..900, 100..600)` avoiding center & overlap. */
export function computeRadialNodePosition(index: number, total: number): { x: number; y: number } {
  const safeTotal = Math.max(1, Math.trunc(Number.isFinite(total) ? total : 1));
  const rawIdx = Math.trunc(Number.isFinite(index) ? index : 0);
  const safeIdx = ((rawIdx % safeTotal) + safeTotal) % safeTotal;
  const theta = -Math.PI / 2 + (2 * Math.PI * safeIdx) / safeTotal;
  const [rx, ry] = safeTotal <= 12 ? [320, 210] : safeIdx % 2 === 0 ? [360, 230] : [230, 145];
  const rawX = Math.round(RELATIONSHIP_PC_CENTER.x + rx * Math.cos(theta));
  const rawY = Math.round(RELATIONSHIP_PC_CENTER.y + ry * Math.sin(theta));
  return { x: Math.min(900, Math.max(100, rawX)), y: Math.min(600, Math.max(100, rawY)) };
}

/** Returns a new map containing only edges whose endpoints both exist in `nodes`. */
export function pruneOrphanEdges(map: RelationshipMapData): RelationshipMapData {
  const safeNodes = Array.isArray(map?.nodes) ? map.nodes : [];
  const safeEdges = Array.isArray(map?.edges) ? map.edges : [];
  const nodeIds = new Set(safeNodes.map((n) => n.id));
  return {
    nodes: [...safeNodes],
    edges: safeEdges.filter((e) => nodeIds.has(e.sourceId) && nodeIds.has(e.targetId)),
  };
}

const normLabel = (label: string) => label.trim().toLowerCase();
const stripDiacritics = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function makeUniqueId(prefix: string, used: Set<string>): string {
  let seq = 1;
  while (used.has(`${prefix}_${seq}`)) seq += 1;
  const id = `${prefix}_${seq}`;
  used.add(id);
  return id;
}

function findFieldString(sheet: CharacterSheetState, targetKey: string, targetId?: string): string {
  for (const card of sheet.cards) {
    for (const f of card.fields) {
      if ((f.key.trim().toLowerCase() === targetKey || (targetId && f.id === targetId)) && typeof f.value === 'string' && f.value.trim()) {
        return f.value.trim();
      }
    }
  }
  return '';
}

function classifyBackground(field: SheetField): { kind: 'ally' | 'contact' | 'mawla'; edgeLabel: string; tone: RelationshipEdgeTone } | null {
  const sig = stripDiacritics(`${field.key} ${field.id} ${field.label}`).replace(/[_-]+/g, ' ');
  if (/\b(allies|ally|aliados?)\b/.test(sig)) return { kind: 'ally', edgeLabel: 'Allies', tone: 'bond' };
  if (/\b(contacts?|contatos?)\b/.test(sig)) return { kind: 'contact', edgeLabel: 'Contacts', tone: 'neutral' };
  if (/\b(mawla|mentors?|mentores?)\b/.test(sig)) {
    return { kind: 'mawla', edgeLabel: /\bmentors?|mentores?\b/.test(sig) ? 'Mentor' : 'Mawla', tone: 'bond' };
  }
  return null;
}

function pickFreeRadialPosition(startIdx: number, total: number, occupied: Set<string>): { x: number; y: number } {
  for (let ringTotal = Math.max(1, total); ringTotal <= RELATIONSHIP_MAX_NODES; ringTotal += 1) {
    for (let offset = 0; offset < ringTotal; offset += 1) {
      const pos = computeRadialNodePosition(startIdx + offset, ringTotal);
      const key = `${pos.x},${pos.y}`;
      if (!occupied.has(key)) {
        occupied.add(key);
        return pos;
      }
    }
  }
  return computeRadialNodePosition(startIdx, total);
}

/** Idempotently seeds/merges WoD relationship nodes & edges from sheet fields without label duplicates. */
export function seedRelationshipMapFromSheet(sheet: CharacterSheetState): RelationshipMapData {
  const base = sheet.relationshipMap ? pruneOrphanEdges(sheet.relationshipMap) : { nodes: [], edges: [] };
  const nodes = base.nodes.slice(0, RELATIONSHIP_MAX_NODES);
  const edges = base.edges.slice(0, RELATIONSHIP_MAX_EDGES);
  const usedNodeIds = new Set(nodes.map((n) => n.id));
  const usedEdgeIds = new Set(edges.map((e) => e.id));
  const seenLabels = new Set(nodes.map((n) => normLabel(n.label)));

  let pcNode = nodes.find((n) => n.kind === 'pc');
  if (!pcNode) {
    const pcLabel = (findFieldString(sheet, 'character_name') || (typeof sheet.characterName === 'string' ? sheet.characterName.trim() : '') || 'PC').slice(0, 80);
    const normPc = normLabel(pcLabel);
    const existingByLabel = nodes.find((n) => normLabel(n.label) === normPc);
    if (existingByLabel) {
      pcNode = existingByLabel;
    } else if (nodes.length < RELATIONSHIP_MAX_NODES) {
      pcNode = { id: makeUniqueId('rel_pc', usedNodeIds), label: pcLabel, kind: 'pc', x: RELATIONSHIP_PC_CENTER.x, y: RELATIONSHIP_PC_CENTER.y };
      nodes.push(pcNode);
      seenLabels.add(normPc);
    }
  }

  const pending: SeedCandidate[] = [];
  const pushCandidate = (c: SeedCandidate) => {
    const norm = normLabel(c.label);
    if (!norm || seenLabels.has(norm) || nodes.length + pending.length >= RELATIONSHIP_MAX_NODES) return;
    seenLabels.add(norm);
    pending.push(c);
  };

  const sire = findFieldString(sheet, 'sire', 'f_sire');
  if (sire) {
    pushCandidate({ idPrefix: 'rel_sire', label: sire.slice(0, 80), kind: 'sire', role: 'Sire', edge: { fromPc: false, label: 'Sire', tone: 'neutral', directional: true } });
  }

  for (const ts of sheet.touchstones ?? []) {
    const label = typeof ts.touchstone === 'string' ? ts.touchstone.trim().slice(0, 80) : '';
    if (!label) continue;
    pushCandidate({
      idPrefix: 'rel_ts',
      label,
      kind: 'touchstone',
      role: typeof ts.conviction === 'string' && ts.conviction.trim() ? ts.conviction.trim().slice(0, 80) : undefined,
      notes: typeof ts.notes === 'string' && ts.notes.trim() ? ts.notes.trim().slice(0, 300) : undefined,
      edge: { fromPc: true, label: 'Touchstone', tone: 'bond', directional: false },
    });
  }

  for (const f of sheet.cards.find((c) => c.id === 'card_backgrounds')?.fields ?? []) {
    const val = typeof f.value === 'number' && Number.isFinite(f.value) ? f.value : 0;
    const match = val > 0 ? classifyBackground(f) : null;
    if (!match) continue;
    const label = (typeof f.label === 'string' && f.label.trim() ? f.label.trim() : match.edgeLabel).slice(0, 80);
    pushCandidate({
      idPrefix: `rel_${match.kind}`,
      label,
      kind: match.kind,
      role: `Rating ${Math.trunc(val)}`,
      edge: { fromPc: true, label: match.edgeLabel, tone: match.tone, directional: false },
    });
  }

  const existingSatellites = nodes.filter((n) => n.id !== pcNode?.id).length;
  const occupied = new Set(nodes.map((n) => `${Math.round(n.x)},${Math.round(n.y)}`));
  pending.forEach((cand, idx) => {
    const pos = pickFreeRadialPosition(existingSatellites + idx, existingSatellites + pending.length, occupied);
    const node: RelationshipNode = {
      id: makeUniqueId(cand.idPrefix, usedNodeIds),
      label: cand.label,
      kind: cand.kind,
      ...(cand.role !== undefined ? { role: cand.role } : {}),
      ...(cand.notes !== undefined ? { notes: cand.notes } : {}),
      ...pos,
    };
    nodes.push(node);
    if (pcNode && edges.length < RELATIONSHIP_MAX_EDGES) {
      edges.push({
        id: makeUniqueId('rel_edge', usedEdgeIds),
        sourceId: cand.edge.fromPc ? pcNode.id : node.id,
        targetId: cand.edge.fromPc ? node.id : pcNode.id,
        label: cand.edge.label.slice(0, 60),
        tone: cand.edge.tone,
        directional: cand.edge.directional,
      });
    }
  });

  return pruneOrphanEdges({ nodes, edges });
}
