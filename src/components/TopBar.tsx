import React, { useCallback, useRef, useState } from 'react';
import { Menu } from 'lucide-react';
import { AppMode, SystemId } from '../core/sheetModel';
import { AppLanguage, AppTranslations } from '../core/i18n';
import { localizeSystemName } from '../core/presetI18n';
import { ThemeMode } from '../utils/theme';
import { type PaperPrintStyle } from '../core/printSheet';
import { TopBarMenuPopover } from './TopBarMenuPopover';

interface TopBarProps {
  systemCode: string;
  activeSystemId: SystemId;
  sheetName?: string;
  mode: AppMode;
  language: AppLanguage;
  theme?: ThemeMode;
  isAudioMuted: boolean;
  diceAnimationEnabled?: boolean;
  activeView?: 'home' | 'sheet' | 'online' | 'vtt' | 'storyteller';
  t: AppTranslations['topBar'];
  printStyle?: PaperPrintStyle;
  onChangePrintStyle?: (style: PaperPrintStyle) => void;
  onGoHome?: () => void;
  onGoOnline?: () => void;
  onGoVtt?: () => void;
  onGoStoryteller?: () => void;
  onChangeSystemCode: (nextCode: string) => void;
  onSwitchSystem: (systemId: SystemId) => void;
  onChangeLanguage: (lang: AppLanguage) => void;
  onChangeTheme?: (theme: ThemeMode) => void;
  onToggleAudioMute: () => void;
  onToggleDiceAnimation?: () => void;
  onModeChange: (mode: AppMode) => void;
  onNewSheet: () => void;
  onOpenModal: () => void;
  onSaveModal: () => void;
  onPrintPdf: (style?: PaperPrintStyle) => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  systemCode, activeSystemId, sheetName, mode, language, theme = 'light',
  isAudioMuted, diceAnimationEnabled = true, activeView = 'sheet', t,
  printStyle = 'gothic-crimson', onChangePrintStyle, onGoHome, onGoOnline,
  onGoVtt, onGoStoryteller, onChangeSystemCode, onSwitchSystem, onChangeLanguage,
  onChangeTheme, onToggleAudioMute, onToggleDiceAnimation = () => {},
  onModeChange, onNewSheet, onOpenModal, onSaveModal, onPrintPdf,
}) => {
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const menuBtnRef = useRef<HTMLButtonElement>(null);
  const handleCloseMenu = useCallback(() => setIsMenuOpen(false), []);

  const isHome = activeView === 'home';
  const isSheet = activeView === 'sheet';
  const trimmedSheetName = sheetName?.trim() || '';
  const systemLabel = localizeSystemName(activeSystemId, systemCode, language);

  const navItems: Array<{ id: 'home' | 'online' | 'vtt' | 'storyteller'; label: string; testId: string; onClick?: () => void }> = [
    { id: 'home', label: t.home, testId: 'topbar-home-btn', onClick: onGoHome },
    { id: 'online', label: t.online, testId: 'topbar-online-btn', onClick: onGoOnline },
    { id: 'vtt', label: t.vtt, testId: 'topbar-vtt-btn', onClick: onGoVtt },
    { id: 'storyteller', label: t.storyteller, testId: 'topbar-storyteller-btn', onClick: onGoStoryteller },
  ];

  return (
    <header
      className="no-print print:hidden topbar-root relative z-[var(--z-topbar)] flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 px-4 sm:px-5 py-2.5 sm:py-3 bg-[var(--bg-card)] border-b-[length:var(--border-width)] border-[var(--border-color)] shrink-0 max-w-full overflow-x-hidden"
      aria-label={t.ariaHeader}
    >
      <nav aria-label={t.ariaHeader} className="flex items-center gap-2 sm:gap-2.5 min-w-0 max-w-full overflow-x-auto">
        {navItems.map((item) =>
          item.onClick ? (
            <button
              key={item.id}
              type="button"
              data-testid={item.testId}
              onClick={item.onClick}
              aria-current={activeView === item.id ? 'page' : undefined}
              className={`font-mono-tech mobile-touch-input min-h-[36px] px-2.5 py-1.5 text-[11px] font-bold tracking-wider uppercase rounded-[var(--radius-pill)] border-[length:var(--border-width)] border-[var(--border-color)] whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                activeView === item.id
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-contrast)]'
                  : 'bg-[var(--bg-card)] text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
              }`}
            >
              {item.label}
            </button>
          ) : null,
        )}
      </nav>

      {isSheet && (
        <div className="flex items-center gap-2 min-w-0 max-w-full">
          {mode === 'edicao' ? (
            <input
              type="text"
              aria-label={t.systemCodeAria}
              value={systemCode}
              onChange={(e) => onChangeSystemCode(e.target.value)}
              className="cyber-input mobile-touch-input min-h-[36px] px-2.5 py-1 text-xs font-bold uppercase tracking-wider w-[240px] max-w-full min-w-0"
            />
          ) : (
            <h1 data-testid="topbar-sheet-title" className="font-mono-tech text-xs sm:text-sm font-bold tracking-wider text-[var(--ink-primary)] uppercase truncate max-w-[320px]">
              {trimmedSheetName ? `${trimmedSheetName} · ${systemLabel}` : systemLabel}
            </h1>
          )}
        </div>
      )}

      <div className="topbar-actions-scroll flex items-center gap-2 sm:gap-2.5 ml-auto max-w-full">
        {isHome && (
          <button
            type="button"
            data-testid="new-sheet-btn"
            onClick={onNewSheet}
            className="cyber-btn-outline topbar-new-sheet-btn min-h-[36px] px-3 py-1.5 text-[11px] font-bold tracking-wider uppercase whitespace-nowrap shrink-0 cursor-pointer"
          >
            + {t.newSheet}
          </button>
        )}

        {isSheet && (
          <div
            role="group"
            aria-label={t.modeSelectorAria}
            className="inline-flex border-[length:var(--border-width)] border-[var(--border-color)] rounded-[var(--radius-pill)] overflow-hidden bg-[var(--bg-card)] shrink-0"
          >
            <button
              type="button"
              aria-pressed={mode === 'jogo'}
              onClick={() => onModeChange('jogo')}
              className={`font-mono-tech min-h-[36px] px-3 py-1.5 text-[11px] font-bold tracking-wider uppercase whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-75 ${
                mode === 'jogo'
                  ? 'bg-[var(--accent-black)] text-[var(--accent-contrast)]'
                  : 'bg-[var(--bg-card)] text-[var(--ink-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.playMode}
            </button>
            <button
              type="button"
              aria-pressed={mode === 'edicao'}
              onClick={() => onModeChange('edicao')}
              className={`font-mono-tech min-h-[36px] px-3 py-1.5 text-[11px] font-bold tracking-wider uppercase whitespace-nowrap shrink-0 border-l-[length:var(--border-width)] border-[var(--border-color)] cursor-pointer transition-colors duration-75 ${
                mode === 'edicao'
                  ? 'bg-[var(--accent-primary)] text-[var(--accent-contrast)]'
                  : 'bg-[var(--bg-card)] text-[var(--ink-muted)] hover:text-[var(--text-primary)]'
              }`}
            >
              {t.editMode}
            </button>
          </div>
        )}

        <button
          ref={menuBtnRef}
          type="button"
          data-testid="topbar-menu-btn"
          aria-expanded={isMenuOpen}
          aria-haspopup="dialog"
          aria-controls="topbar-menu-popover"
          title={t.menuAria}
          onClick={() => setIsMenuOpen((prev) => !prev)}
          className="cyber-btn-outline min-h-[36px] px-3 py-1.5 text-[11px] font-bold tracking-wider uppercase whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Menu className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{t.menuLabel}</span>
        </button>

        <TopBarMenuPopover
          isOpen={isMenuOpen}
          onClose={handleCloseMenu}
          triggerRef={menuBtnRef}
          isSheetView={isSheet}
          activeSystemId={activeSystemId}
          language={language}
          theme={theme}
          isAudioMuted={isAudioMuted}
          diceAnimationEnabled={diceAnimationEnabled}
          printStyle={printStyle}
          t={t}
          onChangeTheme={onChangeTheme}
          onChangeLanguage={onChangeLanguage}
          onToggleAudioMute={onToggleAudioMute}
          onToggleDiceAnimation={onToggleDiceAnimation}
          onOpenModal={onOpenModal}
          onSaveModal={onSaveModal}
          onChangePrintStyle={onChangePrintStyle}
          onPrintPdf={onPrintPdf}
          onSwitchSystem={onSwitchSystem}
        />
      </div>
    </header>
  );
};
