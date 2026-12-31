import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAppStore, wrapMatchIndex } from '../../src/renderer/store/useAppStore';
import { err, ok } from '../../src/shared';
import type { FieldEntity, ChapterEntity, DetailEntity } from '../../src/shared';

const field: FieldEntity = {
  uuid: 'field-1',
  name: 'TypeScript',
  sortOrder: 0,
  createdAt: '',
  updatedAt: '',
  tags: [
    { uuid: 'tag-1', name: 'Language', normalizedName: 'language', createdAt: '', updatedAt: '' },
  ],
};

const chapter: ChapterEntity = {
  uuid: 'chapter-1',
  fieldUuid: 'field-1',
  name: 'React',
  sortOrder: 0,
  createdAt: '',
  updatedAt: '',
  tags: [],
};

const detail: DetailEntity = {
  uuid: 'detail-1',
  chapterUuid: 'chapter-1',
  name: 'Hooks',
  content: 'Use useEffect and useState',
  sortOrder: 0,
  createdAt: '',
  updatedAt: '',
  tags: [],
};

beforeEach(() => {
  vi.stubGlobal('window', {
    kbase: {
      sessionUpdate: vi.fn(async () => ok(null)),
      draftUpdate: vi.fn(async () => ok(null)),
      dbSaveLastSelection: vi.fn(async () => ok(null)),
      detailGet: vi.fn(async () => ok(detail)),
      detailList: vi.fn(async () => ok([detail])),
      chapterList: vi.fn(async () => ok([chapter])),
      fieldList: vi.fn(async () => ok([field])),
      detailUpdateContent: vi.fn(async (_uuid: string, content: string) =>
        ok({ ...detail, content }),
      ),
    },
  });
  useAppStore.setState({
    activeDb: null,
    fields: [],
    chapters: [],
    details: [],
    selected: { fieldUuid: null, chapterUuid: null, detailUuid: null },
    selectedDetail: null,
    fieldFilter: '',
    chapterFilter: '',
    detailFilter: '',
    draftContent: '',
    savedContent: '',
    dirty: false,
    activeMatchIndex: 0,
    unsavedDialog: false,
    pendingAction: null,
  });
});

describe('renderer app store', () => {
  it('restores a complete selection when switching databases', async () => {
    await useAppStore.getState().setSelection({
      fieldUuid: field.uuid,
      chapterUuid: chapter.uuid,
      detailUuid: detail.uuid,
    });
    expect(useAppStore.getState().selected).toEqual({
      fieldUuid: field.uuid,
      chapterUuid: chapter.uuid,
      detailUuid: detail.uuid,
    });
    expect(useAppStore.getState().selectedDetail?.uuid).toBe(detail.uuid);
  });

  it('keeps the pending action when saving fails', async () => {
    const action = vi.fn();
    useAppStore.setState({
      selectedDetail: detail,
      draftContent: 'unsaved',
      savedContent: detail.content,
      dirty: true,
    });
    vi.mocked(window.kbase.detailUpdateContent).mockResolvedValue(err('IO_ERROR', 'Save failed'));
    useAppStore.getState().requestAction(action);
    await useAppStore.getState().resolveSave();
    expect(action).not.toHaveBeenCalled();
    expect(useAppStore.getState().unsavedDialog).toBe(true);
    expect(useAppStore.getState().pendingAction).toBe(action);
  });

  it('tracks independent filters and wraps match navigation using actual count', () => {
    useAppStore.getState().setFieldFilter('type');
    useAppStore.getState().setChapterFilter('react');
    useAppStore.getState().setDetailFilter('use');
    expect(useAppStore.getState().fieldFilter).toBe('type');
    expect(useAppStore.getState().chapterFilter).toBe('react');
    expect(useAppStore.getState().activeMatchIndex).toBe(0);

    useAppStore.getState().nextMatch(3);
    useAppStore.getState().nextMatch(3);
    expect(useAppStore.getState().activeMatchIndex).toBe(2);
    // wraps forward
    useAppStore.getState().nextMatch(3);
    expect(useAppStore.getState().activeMatchIndex).toBe(0);

    // wraps backward
    useAppStore.getState().prevMatch(3);
    expect(useAppStore.getState().activeMatchIndex).toBe(2);
    useAppStore.getState().prevMatch(3);
    expect(useAppStore.getState().activeMatchIndex).toBe(1);
  });

  it('does nothing for match navigation when count is zero', () => {
    useAppStore.setState({ activeMatchIndex: 0 });
    useAppStore.getState().nextMatch(0);
    expect(useAppStore.getState().activeMatchIndex).toBe(0);
    useAppStore.getState().prevMatch(0);
    expect(useAppStore.getState().activeMatchIndex).toBe(0);

    useAppStore.setState({ activeMatchIndex: 5 });
    useAppStore.getState().nextMatch(0);
    useAppStore.getState().prevMatch(0);
    expect(useAppStore.getState().activeMatchIndex).toBe(5);
  });

  it('wrapMatchIndex helper wraps both directions and handles out-of-range', () => {
    expect(wrapMatchIndex(0, 1, 3)).toBe(1);
    expect(wrapMatchIndex(2, 1, 3)).toBe(0);
    expect(wrapMatchIndex(0, -1, 3)).toBe(2);
    expect(wrapMatchIndex(5, 1, 3)).toBe(0); // normalized 5%3=2 -> next 0
    expect(wrapMatchIndex(-1, 1, 3)).toBe(0); // normalized -1 => 2 -> next 0
    expect(wrapMatchIndex(1, 1, 0)).toBe(1); // no-op when count 0
  });

  it('marks content dirty and saves exact Markdown', async () => {
    useAppStore.setState({
      selected: { fieldUuid: 'field-1', chapterUuid: 'chapter-1', detailUuid: detail.uuid },
      selectedDetail: detail,
      savedContent: detail.content,
      draftContent: detail.content,
    });
    useAppStore.getState().setDraftContent('# Exact\n\n- item');
    expect(useAppStore.getState().dirty).toBe(true);
    await useAppStore.getState().saveDetail();
    expect(useAppStore.getState().selectedDetail?.content).toBe('# Exact\n\n- item');
    expect(useAppStore.getState().draftContent).toBe('# Exact\n\n- item');
    expect(useAppStore.getState().dirty).toBe(false);
  });

  it('selects the chapter elaboration automatically', async () => {
    await useAppStore.getState().setSelection({ fieldUuid: field.uuid });
    await useAppStore.getState().setSelection({ chapterUuid: chapter.uuid });
    expect(useAppStore.getState().selected.detailUuid).toBe(detail.uuid);
    expect(useAppStore.getState().selectedDetail?.content).toBe(detail.content);
  });
});
