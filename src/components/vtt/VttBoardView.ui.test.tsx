// @vitest-environment jsdom
import '../../test/setupJsdom';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTranslator } from '../../core/i18n';
import { createDefaultSheet } from '../../core/sheetModel';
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
    ctxSpy = createMockCtx2d();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => ctxSpy as unknown as CanvasRenderingContext2D);
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      cb(0);
      return 1;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {});
  });

  afterEach(() => {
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
});
