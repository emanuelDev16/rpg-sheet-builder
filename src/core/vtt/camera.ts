import type {
  VttCamera, VttDistanceMeasurement, VttDistanceMetric, VttPoint, VttPolylineMeasurement, VttRulerSnapMode,
} from './types.ts';

export const VTT_MIN_ZOOM = 0.25;
export const VTT_MAX_ZOOM = 4.0;
export const VTT_MIN_GRID_SIZE = 20;
export const VTT_MAX_GRID_SIZE = 200;
export const VTT_DEFAULT_GRID_SIZE = 64;

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(VTT_MAX_ZOOM, Math.max(VTT_MIN_ZOOM, zoom));
}

export function clampGridSize(gridSize: number): number {
  if (!Number.isFinite(gridSize)) return VTT_DEFAULT_GRID_SIZE;
  return Math.min(VTT_MAX_GRID_SIZE, Math.max(VTT_MIN_GRID_SIZE, gridSize));
}

export function createDefaultCamera(): VttCamera {
  return { x: 0, y: 0, zoom: 1 };
}

export function worldToScreen(wx: number, wy: number, cam: VttCamera): VttPoint {
  const z = clampZoom(cam.zoom);
  return { x: (wx - cam.x) * z, y: (wy - cam.y) * z };
}

export function screenToWorld(sx: number, sy: number, cam: VttCamera): VttPoint {
  const z = clampZoom(cam.zoom);
  return { x: sx / z + cam.x, y: sy / z + cam.y };
}

export function zoomCameraAtPoint(
  cam: VttCamera,
  screenX: number,
  screenY: number,
  nextZoom: number,
): VttCamera {
  const oldZoom = clampZoom(cam.zoom);
  const zoom = clampZoom(nextZoom);
  if (!Number.isFinite(screenX) || !Number.isFinite(screenY)) {
    return { x: cam.x, y: cam.y, zoom };
  }
  const anchorX = screenX / oldZoom + cam.x;
  const anchorY = screenY / oldZoom + cam.y;
  return {
    x: anchorX - screenX / zoom,
    y: anchorY - screenY / zoom,
    zoom,
  };
}

export function snapWorldToGrid(
  wx: number,
  wy: number,
  gridSize = VTT_DEFAULT_GRID_SIZE,
  sizeCells = 1,
): VttPoint {
  const g = clampGridSize(gridSize);
  const cells = Number.isInteger(sizeCells) && sizeCells >= 1 ? sizeCells : 1;
  if (cells % 2 === 0) {
    return {
      x: Math.round(wx / g) * g || 0,
      y: Math.round(wy / g) * g || 0,
    };
  }
  return {
    x: (Math.floor(wx / g) + 0.5) * g,
    y: (Math.floor(wy / g) + 0.5) * g,
  };
}

const extraAltDiagonals = (diagonals: number): number => Math.floor(diagonals / 2 + 1e-9);

export function measureGridDistance(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  gridSize = VTT_DEFAULT_GRID_SIZE,
  unitsPerCell = 5,
  metric: VttDistanceMetric = 'euclidean',
): VttDistanceMeasurement {
  const g = clampGridSize(gridSize);
  const upc = Number.isFinite(unitsPerCell) && unitsPerCell > 0 ? unitsPerCell : 5;
  const dx = bx - ax;
  const dy = by - ay;
  const worldDistance = Math.hypot(dx, dy);
  const dxCells = Math.abs(dx) / g;
  const dyCells = Math.abs(dy) / g;
  const chebyshevCells = Math.max(dxCells, dyCells);
  const cells = metric === 'chebyshev'
    ? chebyshevCells
    : metric === 'alternating-5-10-5'
      ? chebyshevCells + extraAltDiagonals(Math.min(dxCells, dyCells))
      : worldDistance / g;
  return {
    worldDistance,
    cells,
    units: cells * upc,
    chebyshevCells,
  };
}

const clampRulerCoord = (v: unknown): number => (typeof v !== 'number' || Number.isNaN(v) ? 0 : Math.min(1e9, Math.max(-1e9, v)));

export function snapRulerPoint(
  wx: number,
  wy: number,
  gridSize = VTT_DEFAULT_GRID_SIZE,
  mode: VttRulerSnapMode = 'free',
): VttPoint {
  const x = Number.isFinite(wx) ? clampRulerCoord(wx) : 0;
  const y = Number.isFinite(wy) ? clampRulerCoord(wy) : 0;
  if (mode === 'center') return snapWorldToGrid(x, y, gridSize, 1);
  if (mode === 'corner') return snapWorldToGrid(x, y, gridSize, 2);
  return { x: x || 0, y: y || 0 };
}

export function measurePolylineDistance(
  points: readonly VttPoint[],
  gridSize = VTT_DEFAULT_GRID_SIZE,
  unitsPerCell = 5,
  metric: VttDistanceMetric = 'euclidean',
): VttPolylineMeasurement {
  if (!Array.isArray(points) || points.length < 2) {
    return { totalCells: 0, totalUnits: 0, segments: [] };
  }
  const g = clampGridSize(gridSize);
  const upc = Number.isFinite(unitsPerCell) && unitsPerCell > 0 ? Math.min(unitsPerCell, 10_000) : 5;
  const segments: Array<{ cells: number; units: number }> = [];
  let totalCells = 0;
  let totalUnits = 0;
  let priorDiagonals = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1], b = points[i];
    const ax = clampRulerCoord(a?.x), ay = clampRulerCoord(a?.y);
    const bx = clampRulerCoord(b?.x), by = clampRulerCoord(b?.y);
    let cells: number;
    let units: number;
    if (metric === 'alternating-5-10-5') {
      const dxCells = Math.abs(bx - ax) / g;
      const dyCells = Math.abs(by - ay) / g;
      const nextDiagonals = priorDiagonals + Math.min(dxCells, dyCells);
      cells = Math.max(dxCells, dyCells) + (extraAltDiagonals(nextDiagonals) - extraAltDiagonals(priorDiagonals));
      priorDiagonals = nextDiagonals;
      units = cells * upc;
    } else {
      const d = measureGridDistance(ax, ay, bx, by, g, upc, metric);
      cells = d.cells;
      units = d.units;
    }
    segments.push({ cells, units });
    totalCells += cells;
    totalUnits += units;
  }
  return { totalCells, totalUnits, segments };
}
