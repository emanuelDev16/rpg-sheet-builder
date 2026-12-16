// @vitest-environment jsdom
import '../../test/setupJsdom';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTranslator } from '../../core/i18n';
import { createDefaultSheet } from '../../core/sheetModel';
import { createCyberpunkPreset, createDnd5ePreset } from '../../core/sheetPresets';
import { createDefaultCamera } from '../../core/vtt/camera';
import { createVttScene } from '../../core/vtt/vttSceneModel';
import { VttBoardView } from './VttBoardView';
import { VttCanvasStage } from './VttCanvasStage';

function createMockCtx2d() {
  const fills: string[] = [];
  const strokes: string[] = [];
  const compositeOps: string[] = [];
  const drawImages: Array<{ alpha: number }> = [];
  let _fillStyle = '';
  let _strokeStyle = '';
  const ctx = {
    get fillStyle() { return _fillStyle; },
    set fillStyle(v: string) { _fillStyle = v; },
    get strokeStyle() { return _strokeStyle; },
    set strokeStyle(v: string) { _strokeStyle = v; },
    lineWidth: 1,
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowBlur: 8,
    shadowColor: '#000',
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    fillRect: vi.fn(() => { fills.push(_fillStyle); compositeOps.push(ctx.globalCompositeOperation); }),
    strokeRect: vi.fn(() => { strokes.push(_strokeStyle); }),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(() => { fills.push(_fillStyle); compositeOps.push(ctx.globalCompositeOperation); }),
    stroke: vi.fn(() => { strokes.push(_strokeStyle); }),
    setLineDash: vi.fn(),
    fillText: vi.fn(),
    drawImage: vi.fn(() => { drawImages.push({ alpha: ctx.globalAlpha }); }),
    save: vi.fn(),
    restore: vi.fn(),
    __fills: fills,
    __strokes: strokes,
    __compositeOps: compositeOps,
    __drawImages: drawImages,
  };
  return ctx;
}

describe('VttBoardView UI (JSDOM)', () => {
  const t = createTranslator('en');
  let ctxSpy: ReturnType<typeof createMockCtx2d>;

  beforeEach(() => {
    localStorage.clear();
    ctxSpy = createMockCtx2d();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctxSpy as unknown as CanvasRenderingContext2D);
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  });

  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  function makeSheet() {
    const base = createDefaultSheet();
    return { ...base, id: 'sheet-elena', characterName: 'Elena' };
  }

  it('spawns tokens from active sheet (with HP) and custom NPC, and edits/nudges/deletes token', () => {
    render(<VttBoardView activeSheet={makeSheet()} theme="light" t={t} onBackToSheet={vi.fn()} />);

    fireEvent.click(screen.getByTestId('vtt-spawn-sheet-btn'));
    expect(screen.getByText('Elena')).toBeTruthy();
    expect(screen.getByText('7/7')).toBeTruthy();

    const coordsBefore = screen.getByTestId('vtt-token-coords').textContent;
    fireEvent.click(screen.getByTestId('vtt-nudge-right'));
    fireEvent.click(screen.getByTestId('vtt-nudge-down'));
    expect(screen.getByTestId('vtt-token-coords').textContent).not.toBe(coordsBefore);

    fireEvent.click(screen.getByTestId('vtt-toggle-hidden-btn'));
    expect(screen.getByTestId('vtt-toggle-hidden-btn').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('HIDDEN (GM)')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Size (cells)'), { target: { value: '2' } });
    expect((screen.getByLabelText('Size (cells)') as HTMLSelectElement).value).toBe('2');

    fireEvent.change(screen.getByLabelText('NPC Name'), { target: { value: 'Goblin Scout' } });
    fireEvent.change(screen.getByLabelText('NPC Max HP'), { target: { value: '9' } });
    fireEvent.click(screen.getByTestId('vtt-spawn-npc-btn'));
    expect(screen.getByText('Goblin Scout')).toBeTruthy();
    expect(screen.getByText('9/9')).toBeTruthy();

    fireEvent.click(screen.getByTestId('vtt-delete-token-btn'));
    expect(screen.queryByText('Goblin Scout')).toBeNull();
  });

  it('toggles grid/snap and measures distance with ruler drag', () => {
    render(<VttBoardView activeSheet={makeSheet()} theme="light" t={t} onBackToSheet={vi.fn()} />);

    const gridBtn = screen.getByTestId('vtt-grid-toggle');
    expect(gridBtn.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(gridBtn);
    expect(gridBtn.getAttribute('aria-pressed')).toBe('false');

    const snapBtn = screen.getByTestId('vtt-snap-toggle');
    expect(snapBtn.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(snapBtn);
    expect(snapBtn.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(screen.getByTestId('vtt-tool-ruler'));
    const canvas = screen.getByTestId('vtt-canvas');
    fireEvent.pointerDown(canvas, { clientX: 0, clientY: 0, button: 0 });
    fireEvent.pointerMove(canvas, { clientX: 128, clientY: 0 });
    expect(screen.getByTestId('vtt-ruler-readout').textContent).toContain('10 ft (2.0 cells)');
    fireEvent.pointerUp(canvas);
  });

  it('auto-sorts initiative descending and cycles turns via Next Turn', () => {
    render(<VttBoardView activeSheet={makeSheet()} theme="light" t={t} onBackToSheet={vi.fn()} />);

    const nextBtn = screen.getByTestId('vtt-next-turn-btn');
    expect(nextBtn.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(nextBtn);

    fireEvent.change(screen.getByLabelText('Actor'), { target: { value: 'Guard' } });
    fireEvent.change(screen.getByLabelText('Initiative'), { target: { value: '12' } });
    fireEvent.click(screen.getByTestId('vtt-init-add-btn'));

    fireEvent.change(screen.getByLabelText('Actor'), { target: { value: 'Elena' } });
    fireEvent.change(screen.getByLabelText('Initiative'), { target: { value: '19' } });
    fireEvent.click(screen.getByTestId('vtt-init-add-btn'));

    expect(screen.getByTestId('vtt-init-row-0').textContent).toContain('19 · Elena');
    expect(screen.getByTestId('vtt-init-row-1').textContent).toContain('12 · Guard');
    // Guard was first in turn order, so activeTurnIndex stays on Guard (index 1) until Next Turn advances to Elena (index 0)
    expect(screen.getByTestId('vtt-init-row-1').getAttribute('data-active')).toBe('true');

    fireEvent.click(nextBtn);
    expect(screen.getByTestId('vtt-init-row-0').getAttribute('data-active')).toBe('true');
    fireEvent.click(nextBtn);
    expect(screen.getByTestId('vtt-init-row-1').getAttribute('data-active')).toBe('true');
  });

  it('sanitizes background URLs and renders high-contrast zero-shadow eink canvas palette', () => {
    render(<VttBoardView activeSheet={makeSheet()} theme="eink" t={t} onBackToSheet={vi.fn()} />);
    fireEvent.click(screen.getByTestId('vtt-spawn-sheet-btn'));

    expect(ctxSpy.shadowBlur).toBe(0);
    expect(ctxSpy.__fills).toContain('#FFFFFF');
    expect(ctxSpy.__strokes).toContain('#0B0B0B');

    const urlInput = screen.getByLabelText('Map HTTPS URL');
    fireEvent.change(urlInput, { target: { value: 'javascript:alert(1)' } });
    fireEvent.click(screen.getByTestId('vtt-bg-apply-btn'));
    expect(screen.getByTestId('vtt-bg-error').textContent).toContain('valid HTTPS');

    fireEvent.change(urlInput, { target: { value: 'https://example.com/map.png' } });
    fireEvent.click(screen.getByTestId('vtt-bg-apply-btn'));
    expect(screen.queryByTestId('vtt-bg-error')).toBeNull();
  });

  it('rejects oversized or disallowed map uploads and preserves initiative score 0 for selected token', () => {
    render(<VttBoardView activeSheet={makeSheet()} theme="light" t={t} onBackToSheet={vi.fn()} />);
    fireEvent.click(screen.getByTestId('vtt-spawn-sheet-btn'));

    fireEvent.change(screen.getByLabelText('Initiative'), { target: { value: '0' } });
    fireEvent.click(screen.getByTestId('vtt-init-add-selected-btn'));
    expect(screen.getByTestId('vtt-init-row-0').textContent).toContain('0 · Elena');

    const fileInput = screen.getByLabelText('Upload Local Image (max 2 MB)');
    const svgFile = new File(['<svg/>'], 'bad.svg', { type: 'image/svg+xml' });
    fireEvent.change(fileInput, { target: { files: [svgFile] } });
    expect(screen.getByTestId('vtt-bg-error').textContent).toContain('Invalid image format');

    const hugeFile = { name: 'huge.png', type: 'image/png', size: 2 * 1024 * 1024 + 1 } as File;
    fireEvent.change(fileInput, { target: { files: [hugeFile] } });
    expect(screen.getByTestId('vtt-bg-error').textContent).toContain('2 MB');
  });

  it('toggles GM Fog toolbar, paints reveal rect and hide circle ops, and supports Reveal All / Reset Fog', () => {
    render(<VttBoardView activeSheet={makeSheet()} theme="light" t={t} onBackToSheet={vi.fn()} />);

    expect(screen.getByTestId('vtt-fog-toolbar')).toBeTruthy();
    expect(screen.getByTestId('vtt-fog-status').textContent).toBe('OFF');

    fireEvent.click(screen.getByTestId('vtt-fog-toggle'));
    expect(screen.getByTestId('vtt-fog-toggle').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('vtt-fog-status').textContent).toBe('ON · 0 op(s)');
    expect(ctxSpy.__drawImages.some((d) => d.alpha === 0.55)).toBe(true);

    const canvas = screen.getByTestId('vtt-canvas');
    fireEvent.pointerDown(canvas, { clientX: 10, clientY: 10, button: 0 });
    fireEvent.pointerMove(canvas, { clientX: 110, clientY: 90 });
    fireEvent.pointerUp(canvas);
    expect(screen.getByTestId('vtt-fog-status').textContent).toBe('ON · 1 op(s)');
    expect(ctxSpy.__compositeOps).toContain('destination-out');

    fireEvent.click(screen.getByTestId('vtt-fog-mode-hide'));
    fireEvent.click(screen.getByTestId('vtt-fog-shape-circle'));
    fireEvent.pointerDown(canvas, { clientX: 40, clientY: 40, button: 0 });
    fireEvent.pointerMove(canvas, { clientX: 80, clientY: 40 });
    fireEvent.pointerUp(canvas);
    expect(screen.getByTestId('vtt-fog-status').textContent).toBe('ON · 2 op(s)');
    expect(ctxSpy.__compositeOps).toContain('source-over');

    fireEvent.click(screen.getByTestId('vtt-fog-reveal-all'));
    expect(screen.getByTestId('vtt-fog-status').textContent).toBe('REVEALED · 0 op(s)');

    fireEvent.click(screen.getByTestId('vtt-fog-reset'));
    expect(screen.getByTestId('vtt-fog-status').textContent).toBe('ON · 0 op(s)');

    fireEvent.click(screen.getByTestId('vtt-fog-toggle'));
    expect(screen.getByTestId('vtt-fog-status').textContent).toBe('OFF');
  });

  it('hides GM Fog toolbar for non-GM online players', () => {
    render(
      <VttBoardView
        activeSheet={makeSheet()} theme="light" t={t} onBackToSheet={vi.fn()}
        activeCampaignId="camp-1" campaignRole="player"
      />,
    );
    expect(screen.queryByTestId('vtt-fog-toolbar')).toBeNull();
  });

  it('triggers ephemeral map pings via Ping tool and Shift+Click in eink theme', () => {
    render(<VttBoardView activeSheet={makeSheet()} theme="eink" t={t} onBackToSheet={vi.fn()} />);

    fireEvent.click(screen.getByTestId('vtt-tool-ping'));
    const canvas = screen.getByTestId('vtt-canvas');
    fireEvent.pointerDown(canvas, { clientX: 100, clientY: 120, button: 0 });
    expect(screen.getByTestId('vtt-ping-status').textContent).toContain('Elena');
    expect(ctxSpy.fillText).toHaveBeenCalledWith('Elena', expect.any(Number), expect.any(Number));
    expect(ctxSpy.shadowBlur).toBe(0);

    ctxSpy.fillText.mockClear();
    fireEvent.click(screen.getByTestId('vtt-tool-select'));
    fireEvent.pointerDown(canvas, { clientX: 180, clientY: 160, button: 0, shiftKey: true });
    expect(ctxSpy.fillText).toHaveBeenCalledWith('Elena', expect.any(Number), expect.any(Number));
  });

  it('enforces player-view opacity (1.0), blocks selecting fog-covered tokens, and lets Shift+Click ping in pan mode', () => {
    const onSelectToken = vi.fn();
    const onPing = vi.fn();
    const tok = {
      id: 'tok-enemy', name: 'Ghoul', x: 100, y: 100, sizeCells: 1, color: '#B91C1C', label: 'GH', isHidden: false,
    };
    const coveredScene = createVttScene({
      tokens: [tok],
      fogOfWar: { enabled: true, defaultCovered: true, ops: [] },
    });
    const { rerender } = render(
      <VttCanvasStage
        scene={coveredScene} camera={createDefaultCamera()} tool="pan" snapToGrid={true}
        selectedTokenId={null} theme="light" t={t} isGmView={false}
        onCameraChange={vi.fn()} onSelectToken={onSelectToken} onMoveToken={vi.fn()} onPing={onPing}
      />,
    );

    expect(ctxSpy.__drawImages.some((d) => d.alpha === 1)).toBe(true);
    const canvas = screen.getByTestId('vtt-canvas');
    fireEvent.pointerDown(canvas, { clientX: 100, clientY: 100, button: 0, shiftKey: true });
    expect(onPing).toHaveBeenCalledWith(100, 100);

    const revealedScene = createVttScene({
      tokens: [tok],
      fogOfWar: { enabled: true, defaultCovered: true, ops: [{ id: 'r1', mode: 'reveal', shape: 'rect', x: 60, y: 60, width: 80, height: 80 }] },
    });
    rerender(
      <VttCanvasStage
        scene={coveredScene} camera={createDefaultCamera()} tool="select" snapToGrid={true}
        selectedTokenId={null} theme="light" t={t} isGmView={false}
        onCameraChange={vi.fn()} onSelectToken={onSelectToken} onMoveToken={vi.fn()} onPing={onPing}
      />,
    );
    fireEvent.pointerDown(canvas, { clientX: 100, clientY: 100, button: 0 });
    expect(onSelectToken).toHaveBeenLastCalledWith(null);

    rerender(
      <VttCanvasStage
        scene={revealedScene} camera={createDefaultCamera()} tool="select" snapToGrid={true}
        selectedTokenId={null} theme="light" t={t} isGmView={false}
        onCameraChange={vi.fn()} onSelectToken={onSelectToken} onMoveToken={vi.fn()} onPing={onPing}
      />,
    );
    fireEvent.pointerDown(canvas, { clientX: 100, clientY: 100, button: 0 });
    expect(onSelectToken).toHaveBeenLastCalledWith('tok-enemy');
  });

  it('manages scenes in Scene Selector (create, IME-safe rename, duplicate, delete guard, player pill)', () => {
    const { rerender } = render(<VttBoardView activeSheet={makeSheet()} theme="light" t={t} onBackToSheet={vi.fn()} />);

    fireEvent.click(screen.getByTestId('vtt-scene-trigger'));
    const onlyDel = screen.getByTestId('vtt-scene-delete-scene-1');
    expect(onlyDel.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(onlyDel);
    expect(screen.getByText('SCENES (1)')).toBeTruthy();

    fireEvent.click(screen.getByTestId('vtt-scene-create-btn'));
    expect(screen.getByText('SCENES (2)')).toBeTruthy();
    expect(screen.getByTestId('vtt-scene-delete-scene-1').getAttribute('aria-disabled')).toBe('false');

    fireEvent.click(screen.getByTestId('vtt-scene-rename-scene-1'));
    const renameInput = screen.getByTestId('vtt-scene-rename-input') as HTMLInputElement;
    fireEvent.change(renameInput, { target: { value: 'Crypt Level 1' } });
    fireEvent.keyDown(renameInput, { key: 'Enter', isComposing: true });
    expect(screen.queryByTestId('vtt-scene-rename-input')).toBeTruthy();
    fireEvent.keyDown(renameInput, { key: 'Enter', isComposing: false });
    expect(screen.queryByTestId('vtt-scene-rename-input')).toBeNull();
    expect(screen.getByText('Crypt Level 1')).toBeTruthy();

    fireEvent.click(screen.getByTestId('vtt-scene-duplicate-scene-1'));
    expect(screen.getByText('SCENES (3)')).toBeTruthy();
    expect(screen.getAllByText('Crypt Level 1 (Copy)').length).toBeGreaterThanOrEqual(2);

    fireEvent.click(screen.getByTestId('vtt-scene-delete-scene-1'));
    expect(screen.getByText('SCENES (2)')).toBeTruthy();

    rerender(
      <VttBoardView
        activeSheet={makeSheet()} theme="light" t={t} onBackToSheet={vi.fn()}
        activeCampaignId="camp-1" campaignRole="player"
      />,
    );
    expect(screen.getByTestId('vtt-scene-readonly-pill')).toBeTruthy();
    expect(screen.queryByTestId('vtt-scene-trigger')).toBeNull();
  });

  it('toggles up to 8 token conditions and draws eink glyph badges with +N overflow', () => {
    render(<VttBoardView activeSheet={makeSheet()} theme="eink" t={t} onBackToSheet={vi.fn()} />);
    fireEvent.click(screen.getByTestId('vtt-spawn-sheet-btn'));

    const sixIds = ['impaired', 'frenzy', 'prone', 'concentrating', 'stunned', 'bleeding'] as const;
    for (const id of sixIds) {
      fireEvent.click(screen.getByTestId(`vtt-cond-btn-${id}`));
      expect(screen.getByTestId(`vtt-cond-btn-${id}`).getAttribute('aria-pressed')).toBe('true');
    }
    expect(screen.getByTestId('vtt-cond-counter').textContent).toContain('6/8');
    expect(ctxSpy.shadowBlur).toBe(0);
    expect(ctxSpy.__fills).toContain('#FFFFFF');
    expect(ctxSpy.__strokes).toContain('#0B0B0B');
    for (const glyph of ['!', '▲', '↓', '◎', '+2']) {
      expect(ctxSpy.fillText).toHaveBeenCalledWith(glyph, expect.any(Number), expect.any(Number));
    }

    fireEvent.click(screen.getByTestId('vtt-cond-btn-poisoned'));
    fireEvent.click(screen.getByTestId('vtt-cond-btn-invisible'));
    expect(screen.getByTestId('vtt-cond-counter').textContent).toContain('8/8');
    expect(screen.getByTestId('vtt-cond-limit-hint')).toBeTruthy();
    const markedBtn = screen.getByTestId('vtt-cond-btn-marked');
    expect(markedBtn.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(markedBtn);
    expect(markedBtn.getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByTestId('vtt-cond-counter').textContent).toContain('8/8');

    fireEvent.click(screen.getByTestId('vtt-cond-btn-impaired'));
    expect(screen.getByTestId('vtt-cond-counter').textContent).toContain('7/8');
  });

  it('supports keyboard shortcuts, Alt+Drag quick ruler, Free|Center|Corner snap, and polyline waypoints', () => {
    render(<VttBoardView activeSheet={makeSheet()} theme="light" t={t} onBackToSheet={vi.fn()} />);

    fireEvent.keyDown(window, { key: 'r' });
    expect(screen.getByTestId('vtt-tool-ruler').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('vtt-ruler-snap-group')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'v' });
    expect(screen.getByTestId('vtt-tool-select').getAttribute('aria-pressed')).toBe('true');
    expect(screen.queryByTestId('vtt-ruler-snap-group')).toBeNull();

    fireEvent.keyDown(window, { key: 'h' });
    expect(screen.getByTestId('vtt-tool-pan').getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(window, { key: 'p' });
    expect(screen.getByTestId('vtt-tool-ping').getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(window, { key: 'm' });
    expect(screen.getByTestId('vtt-tool-ruler').getAttribute('aria-pressed')).toBe('true');

    const snapBtn = screen.getByTestId('vtt-snap-toggle');
    expect(snapBtn.getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(window, { key: 'g' });
    expect(snapBtn.getAttribute('aria-pressed')).toBe('false');

    const npcInput = screen.getByLabelText('NPC Name');
    fireEvent.keyDown(npcInput, { key: 'v' });
    expect(screen.getByTestId('vtt-tool-ruler').getAttribute('aria-pressed')).toBe('true');
    fireEvent.keyDown(window, { key: 'v', ctrlKey: true });
    expect(screen.getByTestId('vtt-tool-ruler').getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(screen.getByTestId('vtt-ruler-snap-free'));
    const canvas = screen.getByTestId('vtt-canvas');
    fireEvent.pointerDown(canvas, { clientX: 20, clientY: 20, button: 2 });
    fireEvent.pointerUp(canvas, { clientX: 20, clientY: 20, button: 2 });
    expect(screen.queryByTestId('vtt-ruler-readout')).toBeNull();

    fireEvent.pointerDown(canvas, { clientX: 0, clientY: 0, button: 0 });
    fireEvent.pointerMove(canvas, { clientX: 64, clientY: 0 });
    fireEvent.keyDown(window, { key: ' ', code: 'Space' });
    fireEvent.pointerMove(canvas, { clientX: 64, clientY: 128 });
    expect(screen.getByTestId('vtt-ruler-readout').textContent).toContain('15 ft (3.0 cells) · 5ft + 10ft');

    fireEvent.pointerDown(canvas, { clientX: 64, clientY: 128, button: 2 });
    fireEvent.pointerUp(canvas, { clientX: 64, clientY: 128, button: 2 });
    fireEvent.pointerUp(canvas, { clientX: 64, clientY: 128, button: 0 });
    expect(screen.getByTestId('vtt-ruler-readout')).toBeTruthy();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('vtt-ruler-readout')).toBeNull();
    expect(screen.getByTestId('vtt-tool-select').getAttribute('aria-pressed')).toBe('true');

    fireEvent.pointerDown(canvas, { clientX: 0, clientY: 0, button: 0, altKey: true });
    fireEvent.pointerMove(canvas, { clientX: 128, clientY: 0 });
    expect(screen.getByTestId('vtt-tool-select').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('vtt-ruler-readout').textContent).toContain('10 ft (2.0 cells)');
    fireEvent.pointerUp(canvas, { clientX: 128, clientY: 0, button: 0 });
    expect(screen.queryByTestId('vtt-ruler-readout')).toBeNull();
  });

  it('forwards scene.distanceMetric to VttCanvasStage ruler readout', () => {
    const cam = createDefaultCamera();
    const handlers = { onCameraChange: vi.fn(), onSelectToken: vi.fn(), onMoveToken: vi.fn() };
    const { rerender } = render(
      <VttCanvasStage
        scene={createVttScene({ distanceMetric: 'alternating-5-10-5' })}
        camera={cam} tool="ruler" snapToGrid={true} rulerSnapMode="free"
        selectedTokenId={null} theme="light" t={t} {...handlers}
      />,
    );
    const canvas = screen.getByTestId('vtt-canvas');
    fireEvent.pointerDown(canvas, { clientX: 0, clientY: 0, button: 0 });
    fireEvent.pointerMove(canvas, { clientX: 64, clientY: 64 });
    fireEvent.keyDown(window, { key: ' ', code: 'Space' });
    fireEvent.pointerMove(canvas, { clientX: 128, clientY: 128 });
    expect(screen.getByTestId('vtt-ruler-readout').textContent).toContain('15 ft (3.0 cells) · 5ft + 10ft');
    fireEvent.pointerUp(canvas, { clientX: 128, clientY: 128, button: 0 });

    rerender(
      <VttCanvasStage
        scene={createVttScene({ distanceMetric: 'chebyshev' })}
        camera={cam} tool="ruler" snapToGrid={true} rulerSnapMode="free"
        selectedTokenId={null} theme="light" t={t} {...handlers}
      />,
    );
    fireEvent.pointerDown(canvas, { clientX: 0, clientY: 0, button: 0 });
    fireEvent.pointerMove(canvas, { clientX: 128, clientY: 128 });
    expect(screen.getByTestId('vtt-ruler-readout').textContent).toContain('10 ft (2.0 cells)');
    fireEvent.pointerUp(canvas, { clientX: 128, clientY: 128, button: 0 });
  });

  it('switches scene system presets, preserves manual metric/unit overrides, and updates ruler measurement', () => {
    render(<VttBoardView activeSheet={makeSheet()} theme="light" t={t} onBackToSheet={vi.fn()} />);
    const sysSelect = screen.getByTestId('vtt-scene-system-select') as HTMLSelectElement;
    const metricSelect = screen.getByTestId('vtt-scene-metric-select') as HTMLSelectElement;
    const unitSelect = screen.getByTestId('vtt-scene-unit-select') as HTMLSelectElement;

    fireEvent.change(sysSelect, { target: { value: 'dnd5e' } });
    expect(metricSelect.value).toBe('chebyshev');
    expect(unitSelect.value).toBe('ft');

    fireEvent.change(metricSelect, { target: { value: 'alternating-5-10-5' } });
    fireEvent.change(unitSelect, { target: { value: 'sq' } });
    expect(sysSelect.value).toBe('dnd5e');
    expect(metricSelect.value).toBe('alternating-5-10-5');
    expect(unitSelect.value).toBe('sq');

    fireEvent.change(sysSelect, { target: { value: 'cyberpunk' } });
    expect(metricSelect.value).toBe('euclidean');
    expect(unitSelect.value).toBe('m');

    fireEvent.keyDown(window, { key: 'r' });
    fireEvent.click(screen.getByTestId('vtt-ruler-snap-free'));
    const canvas = screen.getByTestId('vtt-canvas');
    fireEvent.pointerDown(canvas, { clientX: 0, clientY: 0, button: 0 });
    fireEvent.pointerMove(canvas, { clientX: 128, clientY: 0 });
    expect(screen.getByTestId('vtt-ruler-readout').textContent).toContain('4 m (2.0 cells)');
    expect(screen.getByTestId('vtt-ruler-range-band').textContent).toContain('0–6m');
    fireEvent.pointerUp(canvas, { clientX: 128, clientY: 0, button: 0 });

    fireEvent.change(sysSelect, { target: { value: 'wod-v20' } });
    expect(metricSelect.value).toBe('euclidean');
    expect(unitSelect.value).toBe('m');
    fireEvent.pointerDown(canvas, { clientX: 0, clientY: 0, button: 0 });
    fireEvent.pointerMove(canvas, { clientX: 128, clientY: 0 });
    expect(screen.queryByTestId('vtt-ruler-range-band')).toBeNull();
    fireEvent.pointerUp(canvas, { clientX: 128, clientY: 0, button: 0 });
  });

  it('displays Cyberpunk RED DV range bands across thresholds and AC/SP badges in high-contrast e-ink', () => {
    const cam = createDefaultCamera();
    const handlers = { onCameraChange: vi.fn(), onSelectToken: vi.fn(), onMoveToken: vi.fn() };
    const cpScene = createVttScene({
      systemId: 'cyberpunk', unitLabel: 'm', unitsPerCell: 2, distanceMetric: 'euclidean',
      tokens: [{ id: 'cp-1', name: 'V', x: 64, y: 64, sizeCells: 1, color: '#cc0000', label: 'V', sp: 11, isHidden: false }],
    });
    const { rerender } = render(
      <VttCanvasStage
        scene={cpScene} camera={cam} tool="ruler" snapToGrid={true} rulerSnapMode="free"
        selectedTokenId={null} theme="eink" t={t} {...handlers}
      />,
    );
    const canvas = screen.getByTestId('vtt-canvas');
    fireEvent.pointerDown(canvas, { clientX: 0, clientY: 0, button: 0 });
    fireEvent.pointerMove(canvas, { clientX: 256, clientY: 0 });
    expect(screen.getByTestId('vtt-ruler-range-band').textContent).toContain('7–12m');
    fireEvent.pointerMove(canvas, { clientX: 512, clientY: 0 });
    expect(screen.getByTestId('vtt-ruler-range-band').textContent).toContain('13–25m');
    fireEvent.pointerUp(canvas, { clientX: 512, clientY: 0, button: 0 });

    const texts = ctxSpy.fillText.mock.calls.map((c) => String(c[0]));
    expect(texts).toContain('SP 11');
    expect(ctxSpy.shadowBlur).toBe(0);
    expect(ctxSpy.__fills.every((c) => c === '#FFFFFF' || c === '#0B0B0B')).toBe(true);
    expect(ctxSpy.__strokes.every((c) => c === '#FFFFFF' || c === '#0B0B0B')).toBe(true);

    const dndScene = createVttScene({
      systemId: 'dnd5e', unitLabel: 'ft', unitsPerCell: 5, distanceMetric: 'chebyshev',
      tokens: [{ id: 'dnd-1', name: 'Fighter', x: 64, y: 64, sizeCells: 1, color: '#1D4ED8', label: 'F', ac: 18, isHidden: false }],
    });
    ctxSpy.fillText.mockClear();
    rerender(
      <VttCanvasStage
        scene={dndScene} camera={cam} tool="select" snapToGrid={true} rulerSnapMode="free"
        selectedTokenId={null} theme="light" t={t} {...handlers}
      />,
    );
    expect(ctxSpy.fillText.mock.calls.map((c) => String(c[0]))).toContain('AC 18');

    rerender(
      <VttCanvasStage
        scene={createVttScene({ systemId: 'dnd5e' })}
        camera={cam} tool="ruler" snapToGrid={true} rulerSnapMode="free"
        selectedTokenId={null} theme="light" t={t} {...handlers}
      />,
    );
    fireEvent.pointerDown(canvas, { clientX: 0, clientY: 0, button: 0 });
    fireEvent.pointerMove(canvas, { clientX: 128, clientY: 128 });
    expect(screen.getByTestId('vtt-ruler-readout').textContent).toContain('10 ft (2.0 cells)');
    fireEvent.pointerUp(canvas, { clientX: 128, clientY: 128, button: 0 });
  });

  it('extracts D&D 5e AC / Cyberpunk SP on sheet spawn, skips broken AC formulas, and shows read-only rules for players', () => {
    const dndSheet = createDnd5ePreset();
    const { unmount } = render(<VttBoardView activeSheet={dndSheet} theme="light" t={t} onBackToSheet={vi.fn()} />);
    fireEvent.click(screen.getByTestId('vtt-spawn-sheet-btn'));
    expect(ctxSpy.fillText.mock.calls.some((c) => /^AC \d+$/.test(String(c[0])))).toBe(true);
    unmount();

    localStorage.clear();
    ctxSpy.fillText.mockClear();
    const brokenAcSheet = {
      ...dndSheet,
      cards: dndSheet.cards.map((c) => ({
        ...c,
        fields: c.fields.map((f) => (f.id === 'f_ac' ? { ...f, formula: '10 + (' } : f)),
      })),
    };
    const rBroken = render(<VttBoardView activeSheet={brokenAcSheet} theme="light" t={t} onBackToSheet={vi.fn()} />);
    fireEvent.click(screen.getByTestId('vtt-spawn-sheet-btn'));
    expect(ctxSpy.fillText.mock.calls.some((c) => /^AC \d+$/.test(String(c[0])))).toBe(false);
    rBroken.unmount();

    localStorage.clear();
    ctxSpy.fillText.mockClear();
    const cpSheet = createCyberpunkPreset();
    const rCp = render(<VttBoardView activeSheet={cpSheet} theme="light" t={t} onBackToSheet={vi.fn()} />);
    fireEvent.click(screen.getByTestId('vtt-spawn-sheet-btn'));
    expect(ctxSpy.fillText.mock.calls.map((c) => String(c[0]))).toContain(`SP ${cpSheet.cyberpunkState?.armor?.body?.sp ?? 11}`);
    rCp.unmount();

    render(<VttBoardView activeSheet={makeSheet()} theme="light" t={t} activeCampaignId="c1" campaignRole="player" onBackToSheet={vi.fn()} />);
    expect(screen.getByTestId('vtt-scene-rules-readonly')).toBeTruthy();
    expect(screen.queryByTestId('vtt-scene-system-select')).toBeNull();
  });

  it('switches between D&D 5e 5-10-5 metric and Cyberpunk 2m metric with DV range band on ruler', () => {
    render(<VttBoardView activeSheet={makeSheet()} theme="light" t={t} onBackToSheet={vi.fn()} />);
    const sysSelect = screen.getByTestId('vtt-scene-system-select') as HTMLSelectElement;
    const metricSelect = screen.getByTestId('vtt-scene-metric-select') as HTMLSelectElement;
    const unitSelect = screen.getByTestId('vtt-scene-unit-select') as HTMLSelectElement;

    fireEvent.change(sysSelect, { target: { value: 'dnd5e' } });
    fireEvent.change(metricSelect, { target: { value: 'alternating-5-10-5' } });
    fireEvent.keyDown(window, { key: 'r' });
    fireEvent.click(screen.getByTestId('vtt-ruler-snap-free'));

    const canvas = screen.getByTestId('vtt-canvas');
    fireEvent.pointerDown(canvas, { clientX: 0, clientY: 0, button: 0 });
    fireEvent.pointerMove(canvas, { clientX: 128, clientY: 128 });
    expect(screen.getByTestId('vtt-ruler-readout').textContent).toContain('15 ft (3.0 cells)');
    expect(screen.queryByTestId('vtt-ruler-range-band')).toBeNull();
    fireEvent.pointerUp(canvas, { clientX: 128, clientY: 128, button: 0 });

    fireEvent.change(sysSelect, { target: { value: 'cyberpunk' } });
    expect(metricSelect.value).toBe('euclidean');
    expect(unitSelect.value).toBe('m');

    fireEvent.pointerDown(canvas, { clientX: 0, clientY: 0, button: 0 });
    fireEvent.pointerMove(canvas, { clientX: 256, clientY: 0 });
    expect(screen.getByTestId('vtt-ruler-readout').textContent).toContain('8 m (4.0 cells)');
    expect(screen.getByTestId('vtt-ruler-range-band').textContent).toContain('7–12m');
    fireEvent.pointerUp(canvas, { clientX: 256, clientY: 0, button: 0 });
  });

  it('filters conditions by scene system while keeping active legacy conditions visible and removable', () => {
    render(<VttBoardView activeSheet={makeSheet()} theme="light" t={t} onBackToSheet={vi.fn()} />);
    fireEvent.click(screen.getByTestId('vtt-spawn-sheet-btn'));

    const sysSelect = screen.getByTestId('vtt-scene-system-select') as HTMLSelectElement;
    fireEvent.change(sysSelect, { target: { value: 'dnd5e' } });
    const concBtn = screen.getByTestId('vtt-cond-btn-concentrating');
    expect(concBtn).toBeTruthy();
    expect(screen.queryByTestId('vtt-cond-btn-frenzy')).toBeNull();
    expect(screen.queryByTestId('vtt-cond-btn-seriously_wounded')).toBeNull();

    fireEvent.click(concBtn);
    expect(concBtn.getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByTestId('vtt-cond-counter').textContent).toContain('1/8');

    fireEvent.change(sysSelect, { target: { value: 'cyberpunk' } });
    expect(screen.getByTestId('vtt-cond-btn-seriously_wounded')).toBeTruthy();
    expect(screen.queryByTestId('vtt-cond-btn-charmed')).toBeNull();

    const legacyBtn = screen.getByTestId('vtt-cond-btn-concentrating');
    expect(legacyBtn.getAttribute('aria-pressed')).toBe('true');
    expect(legacyBtn.getAttribute('data-legacy-scope')).toBe('true');
    fireEvent.click(legacyBtn);
    expect(screen.getByTestId('vtt-cond-counter').textContent).toContain('0/8');
    expect(screen.queryByTestId('vtt-cond-btn-concentrating')).toBeNull();
  });

  it('supports contextual quick initiative across dnd5e, cyberpunk, wod-v20, and wod-v5 narrative notice', () => {
    render(<VttBoardView activeSheet={makeSheet()} theme="light" t={t} onBackToSheet={vi.fn()} />);
    fireEvent.click(screen.getByTestId('vtt-spawn-sheet-btn'));

    const sysSelect = screen.getByTestId('vtt-scene-system-select') as HTMLSelectElement;
    const rngSpy = vi.spyOn(Math, 'random').mockReturnValue(0.99);

    fireEvent.change(sysSelect, { target: { value: 'dnd5e' } });
    fireEvent.change(screen.getByLabelText('Mod (DEX)'), { target: { value: '3' } });
    fireEvent.click(screen.getByTestId('vtt-init-roll-btn'));
    expect(screen.getByTestId('vtt-init-roll-result').textContent).toContain('1d20 (20) + 3 = 23');
    expect(screen.getByTestId('vtt-init-row-0').textContent).toContain('23 · Elena');

    fireEvent.change(sysSelect, { target: { value: 'cyberpunk' } });
    expect(screen.getByTestId('vtt-init-rule-hint').textContent).toContain('no crit/fumble explosion');
    fireEvent.change(screen.getByLabelText('Actor'), { target: { value: 'Solo' } });
    fireEvent.change(screen.getByLabelText('REF Stat'), { target: { value: '8' } });
    fireEvent.click(screen.getByTestId('vtt-init-roll-btn'));
    expect(screen.getByTestId('vtt-init-roll-result').textContent).toContain('1d10 (10) + 8 = 18');
    expect(screen.getByTestId('vtt-init-row-1').textContent).toContain('18 · Solo');

    rngSpy.mockReturnValue(0.4);
    fireEvent.change(sysSelect, { target: { value: 'wod-v20' } });
    fireEvent.change(screen.getByLabelText('Actor'), { target: { value: 'Brujah' } });
    fireEvent.change(screen.getByLabelText('Base (DEX+WITS)'), { target: { value: '6' } });
    fireEvent.click(screen.getByTestId('vtt-init-roll-btn'));
    expect(screen.getByTestId('vtt-init-roll-result').textContent).toContain('1d10 (5) + 6 = 11');
    expect(screen.getByTestId('vtt-init-row-2').textContent).toContain('11 · Brujah');

    fireEvent.change(sysSelect, { target: { value: 'wod-v5' } });
    expect(screen.getByTestId('vtt-init-v5-notice').textContent).toContain('Narrative / Simultaneous Order (V5)');
    expect(screen.queryByTestId('vtt-init-roll-btn')).toBeNull();

    fireEvent.change(screen.getByLabelText('Actor'), { target: { value: 'Toreador' } });
    fireEvent.change(screen.getByLabelText('Initiative'), { target: { value: '25' } });
    fireEvent.click(screen.getByTestId('vtt-init-add-btn'));
    expect(screen.getByTestId('vtt-init-row-0').textContent).toContain('25 · Toreador');

    fireEvent.click(screen.getByTestId('vtt-next-turn-btn'));
    expect(screen.getByTestId('vtt-init-row-2').getAttribute('data-active')).toBe('true');
  });
});
