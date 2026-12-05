// @vitest-environment jsdom
import '../../test/setupJsdom';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTranslator } from '../../core/i18n';
import { createDefaultSheet } from '../../core/sheetModel';
import { VttBoardView } from './VttBoardView';

function createMockCtx2d() {
  const fills: string[] = [];
  const strokes: string[] = [];
  let _fillStyle = '';
  let _strokeStyle = '';
  const ctx = {
    get fillStyle() { return _fillStyle; },
    set fillStyle(v: string) { _fillStyle = v; },
    get strokeStyle() { return _strokeStyle; },
    set strokeStyle(v: string) { _strokeStyle = v; },
    lineWidth: 1,
    globalAlpha: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowBlur: 8,
    shadowColor: '#000',
    setTransform: vi.fn(),
    fillRect: vi.fn(() => { fills.push(_fillStyle); }),
    strokeRect: vi.fn(() => { strokes.push(_strokeStyle); }),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(() => { fills.push(_fillStyle); }),
    stroke: vi.fn(() => { strokes.push(_strokeStyle); }),
    setLineDash: vi.fn(),
    fillText: vi.fn(),
    drawImage: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    __fills: fills,
    __strokes: strokes,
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
});
