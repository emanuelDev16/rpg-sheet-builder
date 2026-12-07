import React, { useRef, useState } from 'react';
import type { TranslateFn } from '../../core/i18n';
import type { VttSceneListItem } from '../../hooks/useVttSync';
import { AnchoredPopover } from '../AnchoredPopover';

export interface VttSceneSelectorProps {
  scenes: VttSceneListItem[];
  activeSceneId: string;
  activeSceneName: string;
  canManageScenes: boolean;
  maxScenes?: number;
  t: TranslateFn;
  onSelectScene: (sceneId: string) => void;
  onCreateScene: (name?: string) => void;
  onRenameScene: (sceneId: string, name: string) => void;
  onDuplicateScene: (sceneId: string) => void;
  onDeleteScene: (sceneId: string) => void;
}

export const VttSceneSelector: React.FC<VttSceneSelectorProps> = ({
  scenes, activeSceneId, activeSceneName, canManageScenes, maxScenes = 20, t,
  onSelectScene, onCreateScene, onRenameScene, onDuplicateScene, onDeleteScene,
}) => {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');

  if (!canManageScenes) {
    return (
      <span data-testid="vtt-scene-readonly-pill" className="vtt-pill vtt-scene-pill"
        aria-label={t('vtt.scenes.activeLabel', { name: activeSceneName })}>
        {activeSceneName}
      </span>
    );
  }

  const atMax = scenes.length >= maxScenes;
  const onlyOne = scenes.length <= 1;
  const commitRename = (sceneId: string) => {
    const clean = draftName.trim().slice(0, 120);
    if (clean) onRenameScene(sceneId, clean);
    setEditingId(null);
  };

  return (
    <>
      <button ref={triggerRef} type="button" data-testid="vtt-scene-trigger"
        aria-haspopup="dialog" aria-expanded={open}
        aria-label={`${activeSceneName} · ${t('vtt.scenes.selectorAria')}`}
        className="vtt-btn vtt-btn--secondary vtt-scene-trigger" onClick={() => setOpen((v) => !v)}>
        <span className="truncate max-w-[140px]">{activeSceneName}</span>
        <span aria-hidden="true">▾</span>
      </button>

      <AnchoredPopover isOpen={open} onClose={() => { setOpen(false); setEditingId(null); }}
        triggerRef={triggerRef} className="vtt-scene-popover" data-testid="vtt-scene-popover"
        ariaLabel={t('vtt.scenes.menuAria')}>
        <div className="vtt-scene-header">
          <span className="vtt-section-title">{t('vtt.scenes.heading', { count: scenes.length })}</span>
          <button type="button" data-testid="vtt-scene-create-btn" aria-disabled={atMax || undefined}
            className="vtt-btn vtt-btn--primary" onClick={() => { if (!atMax) onCreateScene(); }}>
            {t('vtt.scenes.addBtn')}
          </button>
        </div>
        <ul className="vtt-scene-list">
          {scenes.map((item) => {
            const isActive = item.id === activeSceneId;
            return (
              <li key={item.id} className="vtt-scene-row">
                {editingId === item.id ? (
                  <div className="vtt-scene-rename-row">
                    <input type="text" data-testid="vtt-scene-rename-input"
                      className="vtt-input vtt-scene-rename-input" aria-label={t('vtt.scenes.renameInputAria')}
                      value={draftName} maxLength={120} autoFocus onChange={(e) => setDraftName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.key === 'Enter') { e.preventDefault(); commitRename(item.id); }
                        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setEditingId(null); }
                      }} />
                    <button type="button" data-testid="vtt-scene-rename-save"
                      className="vtt-btn vtt-btn--primary vtt-scene-action" aria-label={t('vtt.scenes.saveRename')}
                      onClick={() => commitRename(item.id)}>
                      <span aria-hidden="true">✓</span>
                    </button>
                    <button type="button" data-testid="vtt-scene-rename-cancel"
                      className="vtt-btn vtt-btn--secondary vtt-scene-action" aria-label={t('vtt.scenes.cancelRename')}
                      onClick={() => setEditingId(null)}>
                      <span aria-hidden="true">✕</span>
                    </button>
                  </div>
                ) : (
                  <>
                    <button type="button" data-testid={`vtt-scene-item-${item.id}`} aria-pressed={isActive}
                      className="vtt-scene-item" onClick={() => { onSelectScene(item.id); setOpen(false); }}>
                      <span className="truncate font-bold">{item.name}</span>
                      {isActive && <span className="vtt-pill">{t('vtt.scenes.activeBadge')}</span>}
                    </button>
                    <button type="button" data-testid={`vtt-scene-rename-${item.id}`}
                      className="vtt-btn vtt-btn--secondary vtt-scene-action" aria-label={t('vtt.scenes.renameAria', { name: item.name })}
                      onClick={() => { setEditingId(item.id); setDraftName(item.name); }}>
                      <span aria-hidden="true">✎</span>
                    </button>
                    <button type="button" data-testid={`vtt-scene-duplicate-${item.id}`}
                      aria-disabled={atMax || undefined} className="vtt-btn vtt-btn--secondary vtt-scene-action"
                      aria-label={t('vtt.scenes.duplicateAria', { name: item.name })}
                      onClick={() => { if (!atMax) onDuplicateScene(item.id); }}>
                      <span aria-hidden="true">⧉</span>
                    </button>
                    <button type="button" data-testid={`vtt-scene-delete-${item.id}`} aria-disabled={onlyOne}
                      className="vtt-btn vtt-btn--danger vtt-scene-action"
                      aria-label={t('vtt.scenes.deleteAria', { name: item.name })}
                      onClick={() => { if (!onlyOne) onDeleteScene(item.id); }}>
                      <span aria-hidden="true">✕</span>
                    </button>
                  </>
                )}
              </li>
            );
          })}
        </ul>
      </AnchoredPopover>
    </>
  );
};
