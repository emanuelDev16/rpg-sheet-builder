import React, { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getTranslations } from '../core/i18n';
import {
  DICE_ANIMATION_STORAGE_KEY,
  persistDiceAnimationPreference,
  readDiceAnimationPreference,
} from '../utils/motionPreferences';
import { ThemeMode } from '../utils/theme';
import { MotionRoot } from './motion/MotionRoot';
import { TopBar } from './TopBar';

function renderTopBar(
  overrides: Partial<React.ComponentProps<typeof TopBar>> = {},
  theme: ThemeMode = 'light',
) {
  const t = getTranslations('pt-BR').topBar;
  const props: React.ComponentProps<typeof TopBar> = {
    systemCode: 'WOD_V5',
    activeSystemId: 'wod',
    sheetName: 'Helena',
    mode: 'jogo',
    language: 'pt-BR',
    theme,
    isAudioMuted: false,
    diceAnimationEnabled: true,
    activeView: 'home',
    t,
    printStyle: 'gothic-crimson',
    onChangePrintStyle: vi.fn(),
    onGoHome: vi.fn(),
    onGoOnline: vi.fn(),
    onGoVtt: vi.fn(),
    onGoStoryteller: vi.fn(),
    onChangeSystemCode: vi.fn(),
    onSwitchSystem: vi.fn(),
    onChangeLanguage: vi.fn(),
    onChangeTheme: vi.fn(),
    onToggleAudioMute: vi.fn(),
    onToggleDiceAnimation: vi.fn(),
    onModeChange: vi.fn(),
    onNewSheet: vi.fn(),
    onOpenModal: vi.fn(),
    onSaveModal: vi.fn(),
    onPrintPdf: vi.fn(),
    ...overrides,
  };

  return {
    props,
    ...render(
      <MotionRoot theme={theme} userEnabled={props.diceAnimationEnabled}>
        <TopBar {...props} />
      </MotionRoot>,
    ),
  };
}

describe('TopBar & TopBarMenuPopover UI (JSDOM)', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
  });

  it('renders contextual home header with + NOVA FICHA and Menu only', () => {
    renderTopBar({ activeView: 'home' });

    expect(screen.getByTestId('topbar-home-btn').getAttribute('aria-current')).toBe('page');
    expect(screen.getByTestId('topbar-online-btn')).toBeTruthy();
    expect(screen.getByTestId('topbar-vtt-btn')).toBeTruthy();
    expect(screen.getByTestId('topbar-storyteller-btn')).toBeTruthy();
    expect(screen.getByTestId('new-sheet-btn').textContent).toContain('+ NOVA FICHA');

    const menuBtn = screen.getByTestId('topbar-menu-btn');
    expect(menuBtn.getAttribute('type')).toBe('button');
    expect(menuBtn.getAttribute('aria-expanded')).toBe('false');

    expect(screen.queryByTestId('topbar-sheet-title')).toBeNull();
    expect(screen.queryByRole('button', { name: 'MODO JOGO' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'MODO EDIÇÃO' })).toBeNull();

    fireEvent.click(menuBtn);
    expect(screen.queryByTestId('topbar-pdf-btn')).toBeNull();
    expect(screen.queryByLabelText('Trocar sistema de RPG')).toBeNull();
  });

  it('renders contextual sheet header and exposes PDF/system controls in menu', () => {
    const { props } = renderTopBar({ activeView: 'sheet', sheetName: 'Helena', mode: 'jogo' });

    expect(screen.getByTestId('topbar-sheet-title').textContent).toContain('Helena');
    expect(screen.queryByTestId('new-sheet-btn')).toBeNull();

    const playBtn = screen.getByRole('button', { name: 'MODO JOGO' });
    const editBtn = screen.getByRole('button', { name: 'MODO EDIÇÃO' });
    expect(playBtn.getAttribute('aria-pressed')).toBe('true');
    expect(editBtn.getAttribute('aria-pressed')).toBe('false');

    fireEvent.click(screen.getByTestId('topbar-menu-btn'));
    expect(screen.getByLabelText('Trocar sistema de RPG')).toBeTruthy();

    fireEvent.click(screen.getByTestId('topbar-pdf-btn'));
    fireEvent.click(screen.getByTestId('pdf-style-option-classic-bw'));
    expect(props.onChangePrintStyle).toHaveBeenCalledWith('classic-bw');
    expect(props.onPrintPdf).toHaveBeenCalledWith('classic-bw');
    expect(screen.queryByTestId('topbar-menu-popover')).toBeNull();
  });

  it('opens menu dialog, enforces native button types, and closes on Escape and outside pointerdown', () => {
    renderTopBar({ activeView: 'sheet' });
    const menuBtn = screen.getByTestId('topbar-menu-btn');

    fireEvent.click(menuBtn);
    expect(menuBtn.getAttribute('aria-expanded')).toBe('true');
    const dialog = screen.getByTestId('topbar-menu-popover');
    expect(dialog.getAttribute('role')).toBe('dialog');

    for (const btn of Array.from(document.querySelectorAll('button'))) {
      expect(btn.getAttribute('type')).toBe('button');
    }

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByTestId('topbar-menu-popover')).toBeNull();
    expect(menuBtn.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(menuBtn);
    expect(screen.getByTestId('topbar-menu-popover')).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByTestId('topbar-menu-popover')).toBeNull();
  });

  it('persists dice animation toggle preference across clicks', () => {
    const t = getTranslations('pt-BR').topBar;
    function Harness() {
      const [enabled, setEnabled] = useState<boolean>(readDiceAnimationPreference);
      const toggle = () => {
        setEnabled((prev) => {
          const next = !prev;
          persistDiceAnimationPreference(next);
          return next;
        });
      };
      return (
        <MotionRoot theme="light" userEnabled={enabled}>
          <TopBar
            systemCode="WOD_V5"
            activeSystemId="wod"
            mode="jogo"
            language="pt-BR"
            theme="light"
            isAudioMuted={false}
            diceAnimationEnabled={enabled}
            activeView="home"
            t={t}
            onChangeSystemCode={vi.fn()}
            onSwitchSystem={vi.fn()}
            onChangeLanguage={vi.fn()}
            onChangeTheme={vi.fn()}
            onToggleAudioMute={vi.fn()}
            onToggleDiceAnimation={toggle}
            onModeChange={vi.fn()}
            onNewSheet={vi.fn()}
            onOpenModal={vi.fn()}
            onSaveModal={vi.fn()}
            onPrintPdf={vi.fn()}
          />
        </MotionRoot>
      );
    }

    render(<Harness />);
    fireEvent.click(screen.getByTestId('topbar-menu-btn'));

    const toggleBtn = screen.getByTestId('dice-animation-toggle');
    expect(toggleBtn.getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(toggleBtn);
    expect(toggleBtn.getAttribute('aria-pressed')).toBe('false');
    expect(localStorage.getItem(DICE_ANIMATION_STORAGE_KEY)).toBe('false');

    fireEvent.click(toggleBtn);
    expect(toggleBtn.getAttribute('aria-pressed')).toBe('true');
    expect(localStorage.getItem(DICE_ANIMATION_STORAGE_KEY)).toBe('true');
  });

  it('invokes open/save actions and preserves data-theme="eink" on popover', () => {
    document.documentElement.setAttribute('data-theme', 'eink');
    const { props } = renderTopBar({ activeView: 'home' }, 'eink');

    fireEvent.click(screen.getByTestId('topbar-menu-btn'));
    expect(screen.getByTestId('topbar-menu-popover').getAttribute('data-theme')).toBe('eink');

    fireEvent.click(screen.getByTestId('topbar-menu-open-btn'));
    expect(props.onOpenModal).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('topbar-menu-popover')).toBeNull();

    fireEvent.click(screen.getByTestId('topbar-menu-btn'));
    fireEvent.click(screen.getByTestId('topbar-menu-save-btn'));
    expect(props.onSaveModal).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('topbar-menu-popover')).toBeNull();
  });

  it('renders editable systemCode input in sheet edit mode and propagates changes', () => {
    const { props } = renderTopBar({ activeView: 'sheet', mode: 'edicao', systemCode: 'WOD_V5' });

    expect(screen.queryByTestId('topbar-sheet-title')).toBeNull();
    const input = screen.getByLabelText('Identificador do sistema') as HTMLInputElement;
    expect(input.value).toBe('WOD_V5');

    fireEvent.change(input, { target: { value: 'V5_CUSTOM' } });
    expect(props.onChangeSystemCode).toHaveBeenCalledWith('V5_CUSTOM');
  });
});
