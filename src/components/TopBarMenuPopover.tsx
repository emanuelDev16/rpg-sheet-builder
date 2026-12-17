import React, { useCallback, useState } from 'react';
import { m } from 'motion/react';
import { ChevronDown, Dices, FolderOpen, Globe, Printer, Save, Volume2, VolumeX } from 'lucide-react';
import { SystemId } from '../core/sheetModel';
import { AppLanguage, AppTranslations, getLocalizedSystemOptions, LANGUAGE_OPTIONS } from '../core/i18n';
import { type PaperPrintStyle } from '../core/printSheet';
import { ThemeMode } from '../utils/theme';
import { AnchoredPopover } from './AnchoredPopover';
import { ThemeSelector } from './ThemeSelector';

export interface TopBarMenuPopoverProps {
  isOpen: boolean;
  onClose: () => void;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
  isSheetView: boolean;
  activeSystemId: SystemId;
  language: AppLanguage;
  theme: ThemeMode;
  isAudioMuted: boolean;
  diceAnimationEnabled: boolean;
  printStyle: PaperPrintStyle;
  t: AppTranslations['topBar'];
  onChangeTheme?: (theme: ThemeMode) => void;
  onChangeLanguage: (lang: AppLanguage) => void;
  onToggleAudioMute: () => void;
  onToggleDiceAnimation: () => void;
  onOpenModal: () => void;
  onSaveModal: () => void;
  onChangePrintStyle?: (style: PaperPrintStyle) => void;
  onPrintPdf: (style?: PaperPrintStyle) => void;
  onSwitchSystem: (systemId: SystemId) => void;
}

export const TopBarMenuPopover: React.FC<TopBarMenuPopoverProps> = ({
  isOpen, onClose, triggerRef, isSheetView, activeSystemId, language, theme,
  isAudioMuted, diceAnimationEnabled, printStyle, t, onChangeTheme, onChangeLanguage,
  onToggleAudioMute, onToggleDiceAnimation, onOpenModal, onSaveModal, onChangePrintStyle,
  onPrintPdf, onSwitchSystem,
}) => {
  const [isPdfOpen, setIsPdfOpen] = useState(false);
  const localizedSystems = getLocalizedSystemOptions(language);
  const styleOptions: Array<{ id: PaperPrintStyle; label: string; desc: string }> = [
    { id: 'gothic-crimson', label: t.pdfStyleGothic, desc: t.pdfStyleGothicDesc },
    { id: 'classic-bw', label: t.pdfStyleClassic, desc: t.pdfStyleClassicDesc },
    { id: 'minimal', label: t.pdfStyleMinimal, desc: t.pdfStyleMinimalDesc },
  ];
  const closeMenu = useCallback(() => {
    setIsPdfOpen(false);
    onClose();
  }, [onClose]);

  return (
    <AnchoredPopover
      isOpen={isOpen}
      onClose={closeMenu}
      triggerRef={triggerRef}
      align="end"
      id="topbar-menu-popover"
      role="dialog"
      ariaLabel={t.menuDialogAria}
      data-testid="topbar-menu-popover"
      className="topbar-menu-popover z-[var(--z-popover)]"
    >
      <m.div
        className="topbar-menu-surface"
        initial={theme === 'eink' ? false : { opacity: 0, y: -4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={theme === 'eink' ? { duration: 0 } : { duration: 0.14, ease: 'easeOut' }}
      >
        {onChangeTheme && (
          <section className="topbar-menu-section">
            <div className="topbar-menu-heading">{t.menuAppearance}</div>
            <ThemeSelector theme={theme} language={language} onChangeTheme={onChangeTheme} className="w-full [&>button]:flex-1" />
          </section>
        )}
        <section className="topbar-menu-section">
          <div className="topbar-menu-heading">{t.menuPreferences}</div>
          <div className="topbar-menu-select-row">
            <label htmlFor="language-switcher-select" className="topbar-menu-label">
              <Globe className="w-3.5 h-3.5 text-[var(--accent-wine)] shrink-0" aria-hidden="true" />
              <span>{t.languageLabel}</span>
            </label>
            <select
              id="language-switcher-select"
              data-testid="language-switcher"
              aria-label={t.languageAria}
              value={language}
              onChange={(e) => onChangeLanguage(e.target.value as AppLanguage)}
              className="cyber-input mobile-touch-input min-h-[36px] px-2 py-1 text-[11px] font-bold uppercase tracking-wider cursor-pointer"
            >
              {LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>{opt.shortLabel}</option>
              ))}
            </select>
          </div>
          <button type="button" data-testid="audio-mute-toggle" aria-pressed={isAudioMuted} title={isAudioMuted ? t.unmuteDiceAria : t.muteDiceAria} onClick={onToggleAudioMute} className="topbar-menu-row-btn">
            <span className="inline-flex items-center gap-2">
              {isAudioMuted ? <VolumeX className="w-3.5 h-3.5 text-[var(--accent-danger)]" aria-hidden="true" /> : <Volume2 className="w-3.5 h-3.5 text-[var(--accent-wine)]" aria-hidden="true" />}
              <span>{t.audioLabel}</span>
            </span>
            <span className="topbar-menu-badge">{isAudioMuted ? t.audioMuted : t.audioOn}</span>
          </button>
          <button type="button" data-testid="dice-animation-toggle" aria-pressed={diceAnimationEnabled} onClick={onToggleDiceAnimation} className="topbar-menu-row-btn">
            <span className="inline-flex items-center gap-2">
              <Dices className="w-3.5 h-3.5 text-[var(--accent-wine)]" aria-hidden="true" />
              <span>{t.diceAnimationLabel}</span>
            </span>
            <span className="topbar-menu-badge">{diceAnimationEnabled ? t.stateOn : t.stateOff}</span>
          </button>
        </section>
        <section className="topbar-menu-section">
          <div className="topbar-menu-heading">{t.menuFile}</div>
          <button type="button" data-testid="topbar-menu-open-btn" onClick={() => { closeMenu(); onOpenModal(); }} className="topbar-menu-row-btn">
            <span className="inline-flex items-center gap-2"><FolderOpen className="w-3.5 h-3.5 text-[var(--accent-wine)]" aria-hidden="true" /><span>{t.openImport}</span></span>
          </button>
          <button type="button" data-testid="topbar-menu-save-btn" onClick={() => { closeMenu(); onSaveModal(); }} className="topbar-menu-row-btn">
            <span className="inline-flex items-center gap-2"><Save className="w-3.5 h-3.5 text-[var(--accent-wine)]" aria-hidden="true" /><span>{t.saveBackup}</span></span>
          </button>
          {isSheetView && (
            <>
              <button type="button" data-testid="topbar-pdf-btn" aria-expanded={isPdfOpen} onClick={() => setIsPdfOpen((prev) => !prev)} className="topbar-menu-row-btn">
                <span className="inline-flex items-center gap-2"><Printer className="w-3.5 h-3.5 text-[var(--accent-wine)]" aria-hidden="true" /><span>{t.exportPdf}</span></span>
                <ChevronDown className={`w-3.5 h-3.5 text-[var(--ink-muted)] ${isPdfOpen ? 'rotate-180' : ''}`} aria-hidden="true" />
              </button>
              {isPdfOpen && (
                <div className="topbar-menu-pdf-list" data-testid="topbar-pdf-menu">
                  {styleOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`pdf-style-option-${opt.id}`}
                      aria-pressed={printStyle === opt.id}
                      onClick={() => { onChangePrintStyle?.(opt.id); onPrintPdf(opt.id); closeMenu(); }}
                      className={`topbar-menu-pdf-option ${printStyle === opt.id ? 'is-selected' : ''}`}
                    >
                      <span className="flex items-center justify-between text-[11px] uppercase"><span>{opt.label}</span>{printStyle === opt.id && <span>✓</span>}</span>
                      <span className="text-[9px] text-[var(--ink-muted)] font-ui leading-tight">{opt.desc}</span>
                    </button>
                  ))}
                  <button type="button" data-testid="pdf-direct-print-btn" onClick={() => { onPrintPdf(printStyle); closeMenu(); }} className="topbar-menu-row-btn is-primary">
                    {t.pdfPrintAction}
                  </button>
                </div>
              )}
              <div className="topbar-menu-select-row">
                <label htmlFor="system-switcher-select" className="topbar-menu-label">{t.systemLabel}</label>
                <select
                  id="system-switcher-select"
                  aria-label={t.systemAria}
                  value={activeSystemId}
                  onChange={(e) => { onSwitchSystem(e.target.value as SystemId); closeMenu(); }}
                  className="cyber-input mobile-touch-input min-h-[36px] px-2 py-1 text-[11px] font-bold uppercase tracking-wider cursor-pointer max-w-[180px]"
                >
                  {localizedSystems.map((opt) => (
                    <option key={opt.id} value={opt.id}>{opt.shortLabel}</option>
                  ))}
                </select>
              </div>
            </>
          )}
        </section>
      </m.div>
    </AnchoredPopover>
  );
};
