import { useEffect, useRef, useState } from 'react';
import { useAppStore } from './store/useAppStore';
import Toolbar from './components/Toolbar';
import StatusBar from './components/StatusBar';
import WelcomeView from './components/WelcomeView';
import EntityPanel from './components/EntityPanel';
import DetailsPanel from './components/DetailsPanel';
import ContextMenu, { type ContextMenuPosition } from './components/ContextMenu';
import { DeleteConfirmDialog, UnsavedDialog } from './components/ConfirmDialog';
import ToastContainer from './components/ToastContainer';
import DatabaseDialog from './components/dialogs/DatabaseDialog';
import GlobalSearchDialog from './components/dialogs/GlobalSearchDialog';
import ExportDialog from './components/dialogs/ExportDialog';
import ImportDialog from './components/dialogs/ImportDialog';
import BackupDialog from './components/dialogs/BackupDialog';
import SettingsDialog from './components/dialogs/SettingsDialog';
import HelpDialog from './components/dialogs/HelpDialog';
import TagEditor from './components/TagEditor';
import { ClearableInput } from './components/ClearableInput';
import { countDetailMatches } from '../shared';
import { zoomShortcutStep } from '../shared/zoomShortcuts';
import type { DeleteSummary, FieldEntity, ChapterEntity } from '../shared';

export default function App() {
  const store = useAppStore();
  const [helpOpen, setHelpOpen] = useState(false);
  const [menu, setMenu] = useState<ContextMenuPosition | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteKind, setDeleteKind] = useState<'field' | 'chapter'>('chapter');
  const [deleteUuid, setDeleteUuid] = useState('');
  const [deleteSummary, setDeleteSummary] = useState<DeleteSummary | null>(null);
  const [namePrompt, setNamePrompt] = useState<{
    title: string;
    initial: string;
    onConfirm: (name: string) => void;
  } | null>(null);
  const [namePromptValue, setNamePromptValue] = useState('');
  const [tagTarget, setTagTarget] = useState<{
    kind: 'field' | 'chapter';
    uuid: string;
    name: string;
  } | null>(null);
  const dragging = useRef<'fields' | 'chapters' | null>(null);

  useEffect(() => {
    void store.initialize();
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = store.settings.theme;
  }, [store.settings.theme]);

  useEffect(() => {
    if (!store.settings.autoSaveEnabled || !store.dirty || !store.selectedDetail) return;
    const timer = window.setTimeout(() => {
      void store.saveDetail();
    }, store.settings.autoSaveDelayMs);
    return () => window.clearTimeout(timer);
  }, [
    store.draftContent,
    store.settings.autoSaveEnabled,
    store.settings.autoSaveDelayMs,
    store.selectedDetail?.uuid,
  ]);

  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      if (!el) return false;
      const tag = el.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (el.isContentEditable) return true;
      return false;
    };

    const focusPanel = (panel: 'field' | 'chapter' | 'detail') => {
      if (panel === 'field') {
        const el = document.getElementById('field-panel-list');
        if (el)
          (el.querySelector<HTMLElement>('[role="option"][aria-selected="true"]') ?? el).focus();
        return;
      }
      if (panel === 'chapter') {
        const el = document.getElementById('chapter-panel-list');
        if (el)
          (el.querySelector<HTMLElement>('[role="option"][aria-selected="true"]') ?? el).focus();
        return;
      }
      const elaboration = document.getElementById('elaboration-panel');
      (elaboration?.querySelector<HTMLElement>('.cm-content') ?? elaboration)?.focus();
    };

    const key = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.key === 'F1') {
        event.preventDefault();
        setHelpOpen(true);
        return;
      }
      if (helpOpen) return;
      const zoomStep = zoomShortcutStep({
        type: 'keyDown',
        key: event.key,
        code: event.code,
        control: event.ctrlKey,
        meta: event.metaKey,
        alt: event.altKey,
      });
      if (zoomStep) {
        event.preventDefault();
        void window.kbase.zoomStep(zoomStep);
        return;
      }
      const mod = event.ctrlKey || event.metaKey;
      const keyLower = event.key.toLowerCase();
      const typing = isTypingTarget(event.target);

      // Alt+1/2/3 focus panels (intended shortcut)
      if (event.altKey && !mod && !event.shiftKey) {
        if (event.key === '1') {
          event.preventDefault();
          focusPanel('field');
          return;
        }
        if (event.key === '2') {
          event.preventDefault();
          focusPanel('chapter');
          return;
        }
        if (event.key === '3') {
          event.preventDefault();
          focusPanel('detail');
          return;
        }
      }

      // F3 / Shift+F3 match navigation, also Cmd+G / Cmd+Shift+G on macOS
      if (event.key === 'F3' || (event.metaKey && keyLower === 'g')) {
        event.preventDefault();
        const state = useAppStore.getState();
        const count = state.selectedDetail
          ? countDetailMatches(
              { ...state.selectedDetail, content: state.draftContent },
              state.detailFilter,
            )
          : 0;
        if (event.shiftKey) state.prevMatch(count);
        else state.nextMatch(count);
        return;
      }

      if (mod && keyLower === 's') {
        event.preventDefault();
        void store.saveDetail();
        return;
      }
      if (mod && event.shiftKey && keyLower === 'k') {
        event.preventDefault();
        store.openDialog('globalSearch');
        return;
      }
      if (mod && event.shiftKey && keyLower === 'i') {
        event.preventDefault();
        store.openDialog('import');
        return;
      }
      if (mod && event.shiftKey && keyLower === 'e') {
        event.preventDefault();
        store.openDialog('export');
        return;
      }
      if (mod && event.shiftKey && keyLower === 'b') {
        event.preventDefault();
        store.openDialog('backup');
        return;
      }
      // Create shortcuts (intended)
      if (mod && event.shiftKey && keyLower === 'f') {
        event.preventDefault();
        if (useAppStore.getState().activeDb) createNamedRef.current('field');
        return;
      }
      if (mod && event.shiftKey && keyLower === 'c') {
        event.preventDefault();
        if (useAppStore.getState().selected.fieldUuid) createNamedRef.current('chapter');
        return;
      }
      // Database actions
      if (mod && !event.shiftKey && keyLower === 'o') {
        event.preventDefault();
        store.requestAction(() => {
          void window.kbase.dbOpen().then(async (result) => {
            if (result.ok && result.data) await store.initialize();
          });
        });
        return;
      }
      if (mod && !event.shiftKey && keyLower === 'n') {
        event.preventDefault();
        store.openDialog('database');
        return;
      }

      if (mod && event.key === ',') {
        event.preventDefault();
        store.openDialog('settings');
        return;
      }
      if (mod && !event.shiftKey && event.key === '1') {
        store.setEditorMode('rendered');
        return;
      }
      if (mod && !event.shiftKey && event.key === '2') {
        store.setEditorMode('live');
        return;
      }
      if (mod && !event.shiftKey && event.key === '3') {
        store.setEditorMode('raw');
        return;
      }
      if (event.key === 'Escape') {
        setMenu(null);
        return;
      }

      // Avoid intercepting plain typing/navigation in inputs/editor
      if (typing) return;
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [store, helpOpen]);

  useEffect(() => {
    const move = (event: MouseEvent) => {
      if (!dragging.current) return;
      if (dragging.current === 'fields') {
        const fields = Math.max(180, Math.min(event.clientX, 420));
        document.documentElement.style.setProperty('--fields-width', `${fields}px`);
      } else {
        const fieldsWidth = store.settings.panelWidths.fields;
        const chapters = Math.max(180, Math.min(event.clientX - fieldsWidth - 5, 420));
        document.documentElement.style.setProperty('--chapters-width', `${chapters}px`);
      }
    };
    const up = () => {
      if (!dragging.current) return;
      const fieldsWidth = parseInt(
        getComputedStyle(document.documentElement).getPropertyValue('--fields-width'),
        10,
      );
      const chaptersWidth = parseInt(
        getComputedStyle(document.documentElement).getPropertyValue('--chapters-width'),
        10,
      );
      const next = {
        fields: Number.isFinite(fieldsWidth) ? fieldsWidth : store.settings.panelWidths.fields,
        chapters: Number.isFinite(chaptersWidth)
          ? chaptersWidth
          : store.settings.panelWidths.chapters,
      };
      void store.setSettings({ panelWidths: next });
      dragging.current = null;
      document
        .querySelectorAll('.resize-divider')
        .forEach((node) => node.classList.remove('dragging'));
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
    return () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
  }, [store]);

  useEffect(() => {
    document.documentElement.style.setProperty(
      '--fields-width',
      `${store.settings.panelWidths.fields}px`,
    );
    document.documentElement.style.setProperty(
      '--chapters-width',
      `${store.settings.panelWidths.chapters}px`,
    );
  }, [store.settings.panelWidths]);

  const createNamed = (kind: 'field' | 'chapter') => {
    setNamePromptValue('');
    setNamePrompt({
      title: `New ${kind} name`,
      initial: '',
      onConfirm: (name) => {
        store.requestAction(() => {
          if (kind === 'field') void store.createField(name);
          if (kind === 'chapter') void store.createChapter(name);
        });
      },
    });
  };
  const createNamedRef = useRef(createNamed);
  createNamedRef.current = createNamed;

  const rename = (kind: 'field' | 'chapter', uuid: string, oldName: string) => {
    setNamePromptValue(oldName);
    setNamePrompt({
      title: `Rename ${kind}`,
      initial: oldName,
      onConfirm: (name) => {
        if (name === oldName) return;
        if (kind === 'field') void store.renameField(uuid, name);
        if (kind === 'chapter') void store.renameChapter(uuid, name);
      },
    });
  };

  const askDelete = async (kind: 'field' | 'chapter', uuid: string) => {
    const state = useAppStore.getState();
    const confirmDeletes = state.settings.confirmDeletes;
    let summary: DeleteSummary | null = null;

    if (kind === 'field') {
      const result = await window.kbase.fieldGetDeleteSummary(uuid);
      if (result.ok) summary = result.data;
      else
        summary = {
          entityKind: 'field',
          uuid,
          name: state.fields.find((f) => f.uuid === uuid)?.name ?? 'Field',
          childChapters: 0,
          childDetails: 0,
        };
    } else if (kind === 'chapter') {
      const result = await window.kbase.chapterGetDeleteSummary(uuid);
      if (result.ok) summary = result.data;
      else
        summary = {
          entityKind: 'chapter',
          uuid,
          name: state.chapters.find((c) => c.uuid === uuid)?.name ?? 'Chapter',
          childChapters: 0,
          childDetails: 0,
        };
    }

    if (!confirmDeletes) {
      if (kind === 'field') await useAppStore.getState().deleteField(uuid);
      if (kind === 'chapter') await useAppStore.getState().deleteChapter(uuid);
      return;
    }

    setDeleteKind(kind);
    setDeleteUuid(uuid);
    setDeleteSummary(summary);
    setDeleteOpen(true);
  };

  const confirmDelete = async () => {
    if (deleteKind === 'field') await store.deleteField(deleteUuid);
    if (deleteKind === 'chapter') await store.deleteChapter(deleteUuid);
    setDeleteOpen(false);
  };

  const openContext = (
    event: React.MouseEvent,
    kind: 'field' | 'chapter',
    item: FieldEntity | ChapterEntity,
  ) => {
    event.preventDefault();
    setMenu({ x: event.clientX, y: event.clientY, kind, uuid: item.uuid, name: item.name });
  };

  const move = (kind: 'field' | 'chapter', uuid: string, direction: -1 | 1) => {
    const list = kind === 'field' ? store.fields : store.chapters;
    const index = list.findIndex((item) => item.uuid === uuid);
    const target = index + direction;
    if (target < 0 || target >= list.length) return;
    const reordered = [...list];
    const item = reordered[index];
    if (!item) return;
    reordered.splice(index, 1);
    reordered.splice(target, 0, item);
    if (kind === 'field') void store.reorderFields(reordered.map((entry) => entry.uuid));
    if (kind === 'chapter') void store.reorderChapters(reordered.map((entry) => entry.uuid));
  };

  const onOpenDatabase = () => store.openDialog('database');

  if (store.loading) return <div role="status">Loading workspace...</div>;

  if (!store.activeDb) {
    return (
      <>
        <WelcomeView
          recents={store.recents}
          onCreate={onOpenDatabase}
          onOpen={() => {
            void window.kbase.dbOpen().then(async (result) => {
              if (result.ok && result.data) await store.initialize();
            });
          }}
          onOpenPath={(path) => {
            void window.kbase.dbOpenPath(path).then(async (result) => {
              if (result.ok) await store.initialize();
            });
          }}
          onRemove={(path) => {
            void window.kbase.dbRemoveRecent(path).then(() => store.initialize());
          }}
          onReveal={(path) => void window.kbase.dbRevealInFolder(path)}
        />
        <DatabaseDialog
          open={store.dialogs.database}
          createOnly
          onClose={() => store.closeDialog('database')}
        />
        <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
        <ToastContainer />
      </>
    );
  }

  return (
    <div className="app-shell">
      <Toolbar
        active={Boolean(store.activeDb)}
        onHome={() => store.requestAction(() => void store.goHome())}
        onSearch={() => store.openDialog('globalSearch')}
        onImport={() => store.openDialog('import')}
        onExport={() => store.openDialog('export')}
        onBackup={() => store.openDialog('backup')}
        onDatabase={onOpenDatabase}
        onSettings={() => store.openDialog('settings')}
        onHelp={() => setHelpOpen(true)}
      />
      <div className="workspace">
        {store.error && (
          <div className="error-banner" role="alert">
            {store.error.message}
            <button type="button" onClick={() => store.setError(null)}>
              Dismiss
            </button>
          </div>
        )}
        <main className="content-grid">
          <EntityPanel
            kind="field"
            title="Fields"
            items={store.fields}
            selectedUuid={store.selected.fieldUuid}
            filter={store.fieldFilter}
            allTags={store.tags}
            onFilter={store.setFieldFilter}
            onSelect={(uuid) =>
              store.requestAction(() => {
                void store.setSelection({ fieldUuid: uuid });
              })
            }
            onAdd={() => createNamed('field')}
            onContextMenu={(event, kind, item) => openContext(event, kind, item)}
            onAttach={store.attachTag}
            onDetach={store.detachTag}
            onRenameTag={store.renameTag}
          />
          <div
            className="resize-divider"
            role="separator"
            aria-orientation="vertical"
            onMouseDown={(event) => {
              event.preventDefault();
              dragging.current = 'fields';
              event.currentTarget.classList.add('dragging');
            }}
          />
          <EntityPanel
            kind="chapter"
            title="Chapters"
            items={store.chapters}
            selectedUuid={store.selected.chapterUuid}
            filter={store.chapterFilter}
            allTags={store.tags}
            onFilter={store.setChapterFilter}
            onSelect={(uuid) =>
              store.requestAction(() => {
                void store.setSelection({ chapterUuid: uuid });
              })
            }
            onAdd={() => createNamed('chapter')}
            onContextMenu={(event, kind, item) => openContext(event, kind, item)}
            onAttach={store.attachTag}
            onDetach={store.detachTag}
            onRenameTag={store.renameTag}
          />
          <div
            className="resize-divider"
            role="separator"
            aria-orientation="vertical"
            onMouseDown={(event) => {
              event.preventDefault();
              dragging.current = 'chapters';
              event.currentTarget.classList.add('dragging');
            }}
          />
          <DetailsPanel
            selected={store.selectedDetail}
            draftContent={store.draftContent}
            dirty={store.dirty}
            mode={store.editorMode}
            filter={store.detailFilter}
            activeMatchIndex={store.activeMatchIndex}
            settingsTheme={store.settings.theme}
            fontSize={store.settings.editorFontSize}
            lineSpacing={store.settings.editorLineSpacing}
            onFilter={store.setDetailFilter}
            onMode={store.setEditorMode}
            onDraft={store.setDraftContent}
            onSave={() => void store.saveDetail()}
            onNext={store.nextMatch}
            onPrev={store.prevMatch}
          />
        </main>
      </div>
      <StatusBar />
      <ContextMenu
        menu={menu}
        onClose={() => setMenu(null)}
        onRename={(uuid, name) => rename(menu?.kind ?? 'chapter', uuid, name)}
        onTags={(kind, uuid) => {
          const source = kind === 'field' ? store.fields : store.chapters;
          const item = source.find((entry) => entry.uuid === uuid);
          if (!item) return;
          if (kind === 'field') {
            store.requestAction(() => {
              void store.setSelection({ fieldUuid: uuid });
            });
          } else if (kind === 'chapter') {
            store.requestAction(() => {
              void store.setSelection({ chapterUuid: uuid });
            });
          }
          setTagTarget({ kind, uuid, name: item.name });
        }}
        onMoveUp={(kind, uuid) => move(kind, uuid, -1)}
        onMoveDown={(kind, uuid) => move(kind, uuid, 1)}
        onDelete={(_kind, uuid) => void askDelete(_kind, uuid)}
      />
      <UnsavedDialog
        open={store.unsavedDialog}
        onSave={() => void store.resolveSave()}
        onDiscard={store.resolveDiscard}
        onCancel={store.resolveCancel}
      />
      <DeleteConfirmDialog
        kind={deleteKind}
        summary={deleteSummary}
        open={deleteOpen}
        onCancel={() => setDeleteOpen(false)}
        onConfirm={() => void confirmDelete()}
      />
      <DatabaseDialog open={store.dialogs.database} onClose={() => store.closeDialog('database')} />
      <GlobalSearchDialog
        open={store.dialogs.globalSearch}
        onClose={() => store.closeDialog('globalSearch')}
      />
      <ExportDialog open={store.dialogs.export} onClose={() => store.closeDialog('export')} />
      <ImportDialog open={store.dialogs.import} onClose={() => store.closeDialog('import')} />
      <BackupDialog open={store.dialogs.backup} onClose={() => store.closeDialog('backup')} />
      <SettingsDialog open={store.dialogs.settings} onClose={() => store.closeDialog('settings')} />
      <HelpDialog open={helpOpen} onClose={() => setHelpOpen(false)} />
      {namePrompt && (
        <div className="dialog-backdrop" role="presentation">
          <div
            className="dialog dialog-small"
            role="dialog"
            aria-modal="true"
            aria-labelledby="name-prompt-title"
          >
            <div className="dialog-header">
              <h2 id="name-prompt-title" className="dialog-title">
                {namePrompt.title}
              </h2>
            </div>
            <div className="dialog-body">
              <ClearableInput
                className="panel-filter"
                aria-label={namePrompt.title}
                value={namePromptValue}
                onChange={(event) => setNamePromptValue(event.target.value)}
                onClear={() => setNamePromptValue('')}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    const name = namePromptValue.trim();
                    if (!name) return;
                    const action = namePrompt.onConfirm;
                    setNamePrompt(null);
                    action(name);
                  }
                  if (event.key === 'Escape') setNamePrompt(null);
                }}
                autoFocus
              />
            </div>
            <div className="dialog-footer">
              <button
                className="secondary-button"
                type="button"
                onClick={() => setNamePrompt(null)}
              >
                Cancel
              </button>
              <button
                className="primary-button"
                type="button"
                onClick={() => {
                  const name = namePromptValue.trim();
                  if (!name) return;
                  const action = namePrompt.onConfirm;
                  setNamePrompt(null);
                  action(name);
                }}
              >
                OK
              </button>
            </div>
          </div>
        </div>
      )}
      {tagTarget &&
        (() => {
          const source = tagTarget.kind === 'field' ? store.fields : store.chapters;
          const item = source.find((entry) => entry.uuid === tagTarget.uuid);
          if (!item) return null;
          return (
            <div className="dialog-backdrop" role="presentation">
              <div
                className="dialog dialog-small"
                role="dialog"
                aria-modal="true"
                aria-labelledby="tag-dialog-title"
              >
                <div className="dialog-header">
                  <h2 id="tag-dialog-title" className="dialog-title">
                    Edit tags: {item.name}
                  </h2>
                </div>
                <div className="dialog-body">
                  <TagEditor
                    tags={item.tags}
                    allTags={store.tags}
                    entityKind={tagTarget.kind}
                    entityUuid={tagTarget.uuid}
                    onAttach={store.attachTag}
                    onDetach={store.detachTag}
                    onRename={store.renameTag}
                  />
                </div>
                <div className="dialog-footer">
                  <button
                    className="primary-button"
                    type="button"
                    onClick={() => setTagTarget(null)}
                  >
                    Done
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
      <ToastContainer />
    </div>
  );
}
