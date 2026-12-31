import { create } from 'zustand';
import type {
  AppSettings,
  AppError,
  DatabaseStateSnapshot,
  DetailEntity,
  FieldEntity,
  ChapterEntity,
  Tag,
  LastSelection,
  RecentDatabaseEntry,
  EditorMode,
} from '../../shared';
import { DEFAULT_APP_SETTINGS } from '../../shared';

export interface ToastMessage {
  id: number;
  tone: 'success' | 'error' | 'info';
  message: string;
}

export interface DialogState {
  database: boolean;
  globalSearch: boolean;
  export: boolean;
  import: boolean;
  backup: boolean;
  settings: boolean;
}

interface AppStoreState {
  activeDb: DatabaseStateSnapshot | null;
  recents: RecentDatabaseEntry[];
  fields: FieldEntity[];
  chapters: ChapterEntity[];
  details: DetailEntity[];
  tags: Tag[];
  selected: LastSelection;
  selectedDetail: DetailEntity | null;
  fieldFilter: string;
  chapterFilter: string;
  detailFilter: string;
  draftContent: string;
  savedContent: string;
  dirty: boolean;
  editorMode: EditorMode;
  activeMatchIndex: number;
  settings: AppSettings;
  loading: boolean;
  error: AppError | null;
  toasts: ToastMessage[];
  dialogs: DialogState;
  unsavedDialog: boolean;
  pendingAction: (() => void) | null;

  initialize: () => Promise<void>;
  goHome: () => Promise<void>;
  refreshActive: () => Promise<void>;
  refreshFields: () => Promise<void>;
  refreshChapters: () => Promise<void>;
  refreshDetails: () => Promise<void>;
  setSelection: (selection: Partial<LastSelection>, persist?: boolean) => Promise<void>;
  setFieldFilter: (value: string) => void;
  setChapterFilter: (value: string) => void;
  setDetailFilter: (value: string) => void;
  setDraftContent: (value: string) => void;
  saveDetail: () => Promise<boolean>;
  setEditorMode: (mode: EditorMode) => void;
  nextMatch: (matchCount: number) => void;
  prevMatch: (matchCount: number) => void;
  setActiveMatchIndex: (index: number) => void;
  requestAction: (action: () => void) => void;
  resolveSave: () => Promise<void>;
  resolveDiscard: () => void;
  resolveCancel: () => void;
  openDialog: (name: keyof DialogState) => void;
  closeDialog: (name: keyof DialogState) => void;
  setSettings: (patch: Partial<AppSettings>) => Promise<void>;
  addToast: (message: string, tone?: ToastMessage['tone']) => void;
  dismissToast: (id: number) => void;
  setError: (error: AppError | null) => void;

  createField: (name: string) => Promise<void>;
  renameField: (uuid: string, name: string) => Promise<void>;
  deleteField: (uuid: string) => Promise<void>;
  reorderFields: (orderedUuids: string[]) => Promise<void>;
  createChapter: (name: string) => Promise<void>;
  renameChapter: (uuid: string, name: string) => Promise<void>;
  deleteChapter: (uuid: string) => Promise<void>;
  reorderChapters: (orderedUuids: string[]) => Promise<void>;
  attachTag: (kind: 'field' | 'chapter' | 'detail', uuid: string, name: string) => Promise<void>;
  detachTag: (kind: 'field' | 'chapter' | 'detail', uuid: string, tagUuid: string) => Promise<void>;
  renameTag: (tagUuid: string, name: string) => Promise<void>;
}

let toastId = 0;

export function wrapMatchIndex(current: number, delta: 1 | -1, count: number): number {
  if (count <= 0) return current;
  const normalized = ((current % count) + count) % count;
  return (normalized + delta + count) % count;
}

export const useAppStore = create<AppStoreState>((set, get) => {
  const handleError = (error: AppError) => {
    set({ error });
    get().addToast(error.message, 'error');
  };

  const persistSelection = (selection: LastSelection) => {
    void window.kbase.dbSaveLastSelection(selection).then((result) => {
      if (!result.ok) handleError(result.error);
    });
  };

  const persistPreferences = (patch: Partial<import('../../shared').SessionPreferences>) => {
    void window.kbase.sessionUpdate(patch).then((result) => {
      if (!result.ok) handleError(result.error);
    });
  };

  const refreshSnapshot = async () => {
    const result = await window.kbase.dbGetSnapshot();
    if (!result.ok) {
      handleError(result.error);
      return;
    }
    set({ activeDb: result.data, tags: result.data.tags });
  };

  return {
    activeDb: null,
    recents: [],
    fields: [],
    chapters: [],
    details: [],
    tags: [],
    selected: { fieldUuid: null, chapterUuid: null, detailUuid: null },
    selectedDetail: null,
    fieldFilter: '',
    chapterFilter: '',
    detailFilter: '',
    draftContent: '',
    savedContent: '',
    dirty: false,
    editorMode: 'live',
    activeMatchIndex: 0,
    settings: DEFAULT_APP_SETTINGS,
    loading: true,
    error: null,
    toasts: [],
    dialogs: {
      database: false,
      globalSearch: false,
      export: false,
      import: false,
      backup: false,
      settings: false,
    },
    unsavedDialog: false,
    pendingAction: null,

    initialize: async () => {
      set({ loading: true });
      const active = await window.kbase.dbGetActive();
      if (!active.ok) {
        handleError(active.error);
        set({ loading: false });
        return;
      }
      const [settings, recents, tags, session] = await Promise.all([
        window.kbase.settingsGet(),
        window.kbase.dbGetRecents(),
        window.kbase.tagList(),
        window.kbase.sessionGet(),
      ]);
      if (settings.ok)
        set({ settings: settings.data, editorMode: settings.data.defaultEditorMode });
      if (recents.ok) set({ recents: recents.data });
      if (tags.ok) set({ tags: tags.data });
      if (session.ok)
        set({
          editorMode:
            session.data.editorMode ?? (settings.ok ? settings.data.defaultEditorMode : 'live'),
          fieldFilter: session.data.fieldFilter,
          chapterFilter: session.data.chapterFilter,
          detailFilter: session.data.detailFilter,
        });
      if (active.data) {
        await refreshSnapshot();
        set({ activeDb: active.data });
        await get().refreshFields();
        const selection = active.data.lastSelection;
        await get().setSelection(selection, false);
      } else {
        set({
          activeDb: null,
          fields: [],
          chapters: [],
          details: [],
          selected: { fieldUuid: null, chapterUuid: null, detailUuid: null },
          selectedDetail: null,
          draftContent: '',
          savedContent: '',
          dirty: false,
        });
      }
      set({ loading: false });
    },

    goHome: async () => {
      const result = await window.kbase.sessionHome();
      if (!result.ok) return handleError(result.error);
      await get().initialize();
    },

    refreshActive: refreshSnapshot,
    refreshFields: async () => {
      if (!get().activeDb) return;
      const result = await window.kbase.fieldList();
      if (result.ok) set({ fields: result.data });
      else handleError(result.error);
    },
    refreshChapters: async () => {
      const fieldUuid = get().selected.fieldUuid;
      if (!fieldUuid) {
        set({ chapters: [], details: [], selectedDetail: null });
        return;
      }
      const result = await window.kbase.chapterList(fieldUuid);
      if (result.ok) set({ chapters: result.data });
      else handleError(result.error);
    },
    refreshDetails: async () => {
      const chapterUuid = get().selected.chapterUuid;
      if (!chapterUuid) {
        set({
          details: [],
          selectedDetail: null,
          draftContent: '',
          savedContent: '',
          dirty: false,
        });
        return;
      }
      const result = await window.kbase.detailList(chapterUuid);
      if (result.ok) set({ details: result.data });
      else handleError(result.error);
    },

    setSelection: async (partial, persist = true) => {
      const previous = get().selected;
      const selected: LastSelection = { ...previous, ...partial };
      if (selected.fieldUuid !== previous.fieldUuid) {
        if (partial.chapterUuid === undefined) selected.chapterUuid = null;
        if (partial.detailUuid === undefined) selected.detailUuid = null;
      } else if (selected.chapterUuid !== previous.chapterUuid) {
        if (partial.detailUuid === undefined) selected.detailUuid = null;
      }
      set({ selected });
      await get().refreshChapters();
      await get().refreshDetails();
      if (selected.chapterUuid) {
        selected.detailUuid = get().details[0]?.uuid ?? null;
      } else {
        selected.detailUuid = null;
      }
      set({ selected });
      if (persist) persistSelection(selected);
      if (selected.detailUuid) {
        const result = await window.kbase.detailGet(selected.detailUuid);
        if (result.ok)
          set({
            selectedDetail: result.data,
            draftContent: result.data.content,
            savedContent: result.data.content,
            dirty: false,
          });
        else handleError(result.error);
      } else {
        set({ selectedDetail: null, draftContent: '', savedContent: '', dirty: false });
      }
    },
    setFieldFilter: (value) => {
      set({ fieldFilter: value });
      persistPreferences({ fieldFilter: value });
    },
    setChapterFilter: (value) => {
      set({ chapterFilter: value });
      persistPreferences({ chapterFilter: value });
    },
    setDetailFilter: (value) => {
      set({ detailFilter: value, activeMatchIndex: 0 });
      persistPreferences({ detailFilter: value });
    },
    setDraftContent: (value) => {
      const state = get();
      const dirty = value !== state.savedContent;
      set({ draftContent: value, dirty });
      if (state.selectedDetail)
        void window.kbase.draftUpdate(
          dirty ? { uuid: state.selectedDetail.uuid, content: value } : null,
        );
    },
    saveDetail: async () => {
      const detail = get().selectedDetail;
      if (!detail) return false;
      const content = get().draftContent;
      const result = await window.kbase.detailUpdateContent(detail.uuid, content);
      if (!result.ok) {
        handleError(result.error);
        return false;
      }
      if (get().selectedDetail?.uuid === detail.uuid) {
        set({
          selectedDetail: result.data,
          savedContent: result.data.content,
          dirty: get().draftContent !== content,
        });
      }
      get().addToast('Detail saved', 'success');
      await get().refreshDetails();
      return true;
    },
    setEditorMode: (editorMode) => {
      set({ editorMode });
      persistPreferences({ editorMode });
    },
    nextMatch: (matchCount) => {
      if (matchCount <= 0) return;
      set((state) => ({ activeMatchIndex: wrapMatchIndex(state.activeMatchIndex, 1, matchCount) }));
    },
    prevMatch: (matchCount) => {
      if (matchCount <= 0) return;
      set((state) => ({
        activeMatchIndex: wrapMatchIndex(state.activeMatchIndex, -1, matchCount),
      }));
    },
    setActiveMatchIndex: (index) => set({ activeMatchIndex: index }),
    requestAction: (action) => {
      if (get().dirty) set({ unsavedDialog: true, pendingAction: action });
      else action();
    },
    resolveSave: async () => {
      const action = get().pendingAction;
      const saveSuccess = await get().saveDetail();
      if (saveSuccess) {
        set({ unsavedDialog: false, pendingAction: null });
        if (action) action();
      }
      // If save fails, keep unsaved dialog open and do NOT run the pending action
    },
    resolveDiscard: () => {
      const action = get().pendingAction;
      void window.kbase.draftUpdate(null);
      set((state) => ({
        unsavedDialog: false,
        pendingAction: null,
        draftContent: state.savedContent,
        dirty: false,
      }));
      if (action) action();
    },
    resolveCancel: () => set({ unsavedDialog: false, pendingAction: null }),
    openDialog: (name) => set((state) => ({ dialogs: { ...state.dialogs, [name]: true } })),
    closeDialog: (name) => set((state) => ({ dialogs: { ...state.dialogs, [name]: false } })),
    setSettings: async (patch) => {
      const result = await window.kbase.settingsUpdate(patch);
      if (!result.ok) handleError(result.error);
      else set({ settings: result.data });
    },
    addToast: (message, tone = 'info') =>
      set((state) => ({ toasts: [...state.toasts, { id: ++toastId, tone, message }] })),
    dismissToast: (id) =>
      set((state) => ({ toasts: state.toasts.filter((toast) => toast.id !== id) })),
    setError: (error) => set({ error }),

    createField: async (name) => {
      const result = await window.kbase.fieldCreate(name);
      if (!result.ok) return handleError(result.error);
      await get().refreshFields();
      await get().setSelection({ fieldUuid: result.data.uuid });
    },
    renameField: async (uuid, name) => {
      const result = await window.kbase.fieldRename(uuid, name);
      if (!result.ok) handleError(result.error);
      else await get().refreshFields();
    },
    deleteField: async (uuid) => {
      const fields = get().fields;
      const index = fields.findIndex((field) => field.uuid === uuid);
      const result = await window.kbase.fieldDelete(uuid);
      if (!result.ok) return handleError(result.error);
      await get().refreshFields();
      const remaining = get().fields;
      const next = remaining[Math.min(index, remaining.length - 1)];
      await get().setSelection({
        fieldUuid: next?.uuid ?? null,
        chapterUuid: null,
        detailUuid: null,
      });
    },
    reorderFields: async (orderedUuids) => {
      const result = await window.kbase.fieldReorder(orderedUuids);
      if (!result.ok) handleError(result.error);
      else set({ fields: result.data });
    },
    createChapter: async (name) => {
      const fieldUuid = get().selected.fieldUuid;
      if (!fieldUuid) return;
      const result = await window.kbase.chapterCreate(fieldUuid, name);
      if (!result.ok) return handleError(result.error);
      await get().refreshChapters();
      get().setEditorMode('live');
      await get().setSelection({ chapterUuid: result.data.uuid });
    },
    renameChapter: async (uuid, name) => {
      const result = await window.kbase.chapterRename(uuid, name);
      if (!result.ok) handleError(result.error);
      else await get().refreshChapters();
    },
    deleteChapter: async (uuid) => {
      const chapters = get().chapters;
      const index = chapters.findIndex((chapter) => chapter.uuid === uuid);
      const result = await window.kbase.chapterDelete(uuid);
      if (!result.ok) return handleError(result.error);
      await get().refreshChapters();
      const remaining = get().chapters;
      const next = remaining[Math.min(index, remaining.length - 1)];
      await get().setSelection({ chapterUuid: next?.uuid ?? null, detailUuid: null });
    },
    reorderChapters: async (orderedUuids) => {
      const fieldUuid = get().selected.fieldUuid;
      if (!fieldUuid) return;
      const result = await window.kbase.chapterReorder(fieldUuid, orderedUuids);
      if (!result.ok) handleError(result.error);
      else set({ chapters: result.data });
    },
    attachTag: async (kind, uuid, name) => {
      const result = await window.kbase.tagAttach({
        entityKind: kind,
        entityUuid: uuid,
        tagName: name,
      });
      if (!result.ok) return handleError(result.error);
      set({ tags: result.data });
      await get().refreshFields();
      await get().refreshChapters();
      await get().refreshDetails();
    },
    detachTag: async (kind, uuid, tagUuid) => {
      const result = await window.kbase.tagDetach({ entityKind: kind, entityUuid: uuid, tagUuid });
      if (!result.ok) return handleError(result.error);
      set({ tags: result.data });
      await get().refreshFields();
      await get().refreshChapters();
      await get().refreshDetails();
    },
    renameTag: async (tagUuid, name) => {
      const result = await window.kbase.tagRename({ tagUuid, newName: name });
      if (!result.ok) handleError(result.error);
      else {
        await get().refreshFields();
        await get().refreshChapters();
        await get().refreshDetails();
      }
    },
  };
});
