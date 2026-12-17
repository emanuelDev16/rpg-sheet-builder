import React, { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { getTranslations } from '../core/i18n';
import { createDefaultSheet } from '../core/sheetModel';
import { HomeSheetItem, HomeSystemItem, HomeView } from './HomeView';
import { MotionRoot } from './motion/MotionRoot';
import { SheetModal } from './SheetModal';
import { TopBar } from './TopBar';

const SYSTEMS: HomeSystemItem[] = [
  { id: 'wod', name: 'WoD', description: 'World of Darkness' },
  { id: 'dnd5e', name: 'D&D 5e', description: 'SRD 5.1' },
  { id: 'cyberpunk', name: 'Cyberpunk', description: 'RED' },
  { id: 'default', name: 'Genérico', description: 'Generic' },
];

const WOD_SHEET: HomeSheetItem = {
  id: 's-wod',
  name: 'Nadia Voss',
  systemId: 'wod',
  updatedAt: '2026-06-01T12:00:00.000Z',
  xp: 14,
};

const WOD_SHEET_2: HomeSheetItem = {
  id: 's-wod-2',
  name: 'Julian Cross',
  systemId: 'wod',
  updatedAt: '2026-05-20T10:00:00.000Z',
};

const DND_SHEET: HomeSheetItem = {
  id: 's-dnd',
  name: 'Lyra Vance',
  systemId: 'dnd5e',
  updatedAt: '2026-05-30T09:00:00.000Z',
};

function makeProps(overrides: Partial<React.ComponentProps<typeof HomeView>> = {}): React.ComponentProps<typeof HomeView> {
  return {
    sheets: [WOD_SHEET, DND_SHEET],
    activeSheet: WOD_SHEET,
    systems: SYSTEMS,
    language: 'pt-BR',
    onContinueSheet: vi.fn(),
    onSelectSheet: vi.fn(),
    onNewSheet: vi.fn(),
    onDuplicateSheet: vi.fn(),
    onDeleteSheet: vi.fn(),
    onOpenImportExport: vi.fn(),
    onOpenRules: vi.fn(),
    ...overrides,
  };
}

function ModalHarness({ sheets }: { sheets: HomeSheetItem[] }) {
  const [modalMode, setModalMode] = useState<'new' | 'open' | 'save' | null>(null);
  const tr = getTranslations('pt-BR');
  const baseSheet = createDefaultSheet();
  return (
    <MotionRoot theme="light" userEnabled={false}>
      <TopBar
        systemCode="WOD_V5"
        activeSystemId="wod"
        mode="jogo"
        language="pt-BR"
        theme="light"
        isAudioMuted={false}
        activeView="home"
        t={tr.topBar}
        onChangeSystemCode={vi.fn()}
        onSwitchSystem={vi.fn()}
        onChangeLanguage={vi.fn()}
        onToggleAudioMute={vi.fn()}
        onModeChange={vi.fn()}
        onNewSheet={() => setModalMode('new')}
        onOpenModal={vi.fn()}
        onSaveModal={vi.fn()}
        onPrintPdf={vi.fn()}
      />
      <HomeView {...makeProps({ sheets, activeSheet: sheets[0], onNewSheet: () => setModalMode('new') })} />
      <SheetModal
        mode={modalMode}
        sheet={baseSheet}
        activeSystemId="wod"
        language="pt-BR"
        t={tr.modal}
        onClose={() => setModalMode(null)}
        onCreateNewSheet={vi.fn()}
        onLoadPreset={vi.fn()}
        onSaveLocal={vi.fn()}
        onPrintPdf={vi.fn()}
      />
    </MotionRoot>
  );
}

describe('HomeView UI (Option A)', () => {
  it('removes duplicated creation grid, theme strip, and stacked tags while keeping clean blocks', () => {
    render(<HomeView {...makeProps()} />);

    expect(screen.queryByText(/GRID\/\/SHEET/i)).toBeNull();
    expect(screen.queryByRole('button', { name: 'CLARO' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'ESCURO' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'E-INK' })).toBeNull();
    expect(screen.queryByText(/CRIAR NOVA FICHA/i)).toBeNull();
    expect(screen.queryByText(/FICHA PERSONALIZADA/i)).toBeNull();
    expect(screen.queryByTestId('home-create-wod-v5')).toBeNull();
    expect(screen.queryByTestId('home-create-wod-v20')).toBeNull();
    expect(screen.queryByText('// SESSÃO_ATIVA')).toBeNull();
    expect(screen.queryByText('// MEUS_PERSONAGENS')).toBeNull();
    expect(screen.queryByText(/SYS::/i)).toBeNull();

    expect(screen.getByRole('heading', { name: '// Mesa Atual' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '// Fichas Salvas' })).toBeTruthy();
    const xpBadge = screen.getByText('14 XP');
    expect(xpBadge.className).toContain('tabular-nums');
    expect(screen.getByRole('button', { name: 'CONTINUAR FICHA →' })).toBeTruthy();
  });

  it('hides system filter pills when fewer than 2 distinct systems exist and shows only present systems otherwise', () => {
    const { rerender } = render(<HomeView {...makeProps({ sheets: [WOD_SHEET, WOD_SHEET_2] })} />);
    expect(screen.queryByRole('group', { name: 'Filtrar fichas por sistema' })).toBeNull();

    rerender(<HomeView {...makeProps({ sheets: [WOD_SHEET, DND_SHEET] })} />);
    const group = screen.getByRole('group', { name: 'Filtrar fichas por sistema' });
    expect(within(group).getByRole('button', { name: 'TODOS (2)' })).toBeTruthy();
    expect(within(group).getByRole('button', { name: 'WoD' })).toBeTruthy();
    expect(within(group).getByRole('button', { name: 'D&D 5e' })).toBeTruthy();
    expect(within(group).queryByRole('button', { name: /Cyberpunk/i })).toBeNull();
    expect(within(group).queryByRole('button', { name: /Genérico/i })).toBeNull();

    fireEvent.click(within(group).getByRole('button', { name: 'D&D 5e' }));
    expect(screen.getByText('1 / 2')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Abrir Lyra Vance' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Abrir Nadia Voss' })).toBeNull();

    rerender(<HomeView {...makeProps({ sheets: [WOD_SHEET] })} />);
    expect(screen.queryByRole('group', { name: 'Filtrar fichas por sistema' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Abrir Nadia Voss' })).toBeTruthy();

    rerender(<HomeView {...makeProps({ sheets: [WOD_SHEET, DND_SHEET] })} />);
    const restoredGroup = screen.getByRole('group', { name: 'Filtrar fichas por sistema' });
    expect(within(restoredGroup).getByRole('button', { name: 'TODOS (2)' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText('2 / 2')).toBeTruthy();
  });

  it('renders clean empty state without hero/filters and calls onNewSheet from + CRIAR PRIMEIRA FICHA', () => {
    const onNewSheet = vi.fn();
    render(<HomeView {...makeProps({ sheets: [], activeSheet: undefined, onNewSheet })} />);

    expect(screen.queryByRole('heading', { name: '// Mesa Atual' })).toBeNull();
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.queryByRole('group', { name: 'Filtrar fichas por sistema' })).toBeNull();

    const createBtn = screen.getByTestId('home-create-first-btn');
    expect(createBtn.textContent).toContain('+ CRIAR PRIMEIRA FICHA');
    fireEvent.click(createBtn);
    expect(onNewSheet).toHaveBeenCalledTimes(1);
  });

  it('opens SheetModal from TopBar + NOVA FICHA and empty state CTA, and closes on Escape or backdrop', () => {
    const { rerender } = render(<ModalHarness sheets={[WOD_SHEET]} />);

    fireEvent.click(screen.getByTestId('new-sheet-btn'));
    const dialog = screen.getByRole('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(screen.getByTestId('new-sheet-system-wod')).toBeTruthy();
    expect(screen.getByTestId('new-sheet-system-dnd5e')).toBeTruthy();
    expect(screen.getByTestId('new-sheet-system-cyberpunk')).toBeTruthy();
    expect(screen.getByTestId('new-sheet-system-default')).toBeTruthy();
    expect(screen.getByTestId('new-sheet-system-blank')).toBeTruthy();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();

    rerender(<ModalHarness sheets={[]} />);
    fireEvent.click(screen.getByTestId('home-create-first-btn'));
    const reopenedDialog = screen.getByRole('dialog');
    const overlay = reopenedDialog.parentElement as HTMLElement;
    fireEvent.pointerDown(overlay, { target: overlay });
    fireEvent.click(overlay, { target: overlay });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
