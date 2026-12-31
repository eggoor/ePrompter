import { _electron as electron, expect, test } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('zooms with plus and minus shortcuts like the View menu', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'eprompter-zoom-'));
  const app = await electron.launch({
    args: ['.'],
    env: { ...process.env, EPROMPTER_TEST_USER_DATA: directory },
  });
  try {
    const page = await app.firstWindow();
    await expect(page.getByTestId('welcome-view')).toBeVisible();
    const zoom = () =>
      app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0]!.webContents.getZoomLevel(),
      );
    const initial = await zoom();
    await page.keyboard.press('Control+Shift+Equal');
    await expect.poll(zoom).toBe(initial + 0.5);
    await page.keyboard.press('Control+Equal');
    await expect.poll(zoom).toBe(initial + 1);
    await page.keyboard.press('Control+Minus');
    await expect.poll(zoom).toBe(initial + 0.5);
  } finally {
    await app.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('launches and persists a knowledge base through the desktop API', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'eprompter-e2e-'));
  const app = await electron.launch({
    args: ['.'],
    env: { ...process.env, EPROMPTER_TEST_USER_DATA: directory },
  });
  try {
    const page = await app.firstWindow();
    await expect(page.locator('#root')).not.toBeEmpty();
    const filePath = path.join(directory, 'example.kbase.db');
    const result = await page.evaluate(async (databasePath) => {
      const created = await window.kbase.dbCreate({ filePath: databasePath, name: 'Example' });
      if (!created.ok) return created;
      const field = await window.kbase.fieldCreate('Field');
      if (!field.ok) return field;
      const chapter = await window.kbase.chapterCreate(field.data.uuid, 'Chapter');
      if (!chapter.ok) return chapter;
      const details = await window.kbase.detailList(chapter.data.uuid);
      if (!details.ok || !details.data[0]) throw new Error('Missing elaboration');
      return window.kbase.detailUpdateContent(details.data[0].uuid, '# Persisted');
    }, filePath);
    expect(result.ok).toBe(true);
    if (!result.ok) throw new Error(result.error.message);
    const reopened = await page.evaluate(
      async ({ databasePath, detailUuid }) => {
        await window.kbase.dbClose();
        const opened = await window.kbase.dbOpenPath(databasePath);
        if (!opened.ok) return opened;
        return window.kbase.detailGet(detailUuid);
      },
      { databasePath: filePath, detailUuid: result.data.uuid },
    );
    expect(reopened.ok).toBe(true);
    if (reopened.ok) expect(reopened.data.content).toBe('# Persisted');
  } finally {
    await app.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('creates the hierarchy and saves Markdown through the interface', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'eprompter-ui-'));
  const app = await electron.launch({
    args: ['.'],
    env: { ...process.env, EPROMPTER_TEST_USER_DATA: directory },
  });
  try {
    const page = await app.firstWindow();
    const created = await page.evaluate(
      (filePath) => window.kbase.dbCreate({ filePath, name: 'UI test' }),
      path.join(directory, 'ui.kbase.db'),
    );
    expect(created.ok).toBe(true);
    await page.reload();
    const toolbar = page.getByRole('toolbar', { name: 'Application toolbar' });
    await expect(toolbar).toHaveAttribute('aria-orientation', 'vertical');
    await expect(toolbar).toHaveText('');
    const sidebar = await toolbar.boundingBox();
    const fields = await page.getByTestId('field-panel').boundingBox();
    expect(sidebar && fields && sidebar.x + sidebar.width <= fields.x).toBeTruthy();
    const status = await page.getByTestId('status-bar').boundingBox();
    expect(
      sidebar && status && status.x === 0 && sidebar.y + sidebar.height <= status.y,
    ).toBeTruthy();
    await page.keyboard.press('F1');
    const help = page.getByTestId('help-dialog');
    await expect(help).toBeVisible();
    await expect(help.getByText('Keyboard shortcuts')).toBeVisible();
    const helpBounds = await help.boundingBox();
    expect(helpBounds && helpBounds.width > helpBounds.height).toBeTruthy();
    await expect(help.locator('.help-shortcuts')).toHaveCSS('column-count', '2');
    await page.keyboard.press('Escape');
    await expect(help).toHaveCount(0);
    await page.getByTestId('toolbar-help').click();
    await expect(help).toBeVisible();
    await help.getByRole('button', { name: 'Close help' }).click();
    await page.getByTestId('toolbar-settings').click();
    const settings = page.getByTestId('settings-dialog');
    await expect(settings).toBeVisible();
    await expect(settings.getByText('Keyboard shortcuts')).toHaveCount(0);
    await settings.getByRole('button', { name: 'Close' }).click();
    if (process.platform === 'win32') {
      expect(
        await app.evaluate(({ BrowserWindow }) =>
          BrowserWindow.getAllWindows()[0]!.isMenuBarVisible(),
        ),
      ).toBe(false);
    }
    for (const [kind, name] of [
      ['field', 'Science'],
      ['chapter', 'Physics'],
    ]) {
      await page.getByTestId(`add-${kind}`).click();
      const dialog = page.getByRole('dialog');
      await dialog.getByRole('textbox').fill(name!);
      await dialog.getByRole('button', { name: 'OK' }).click();
      await expect(dialog).toHaveCount(0);
    }
    const editor = page.locator('.cm-content');
    await expect(editor).toBeVisible();
    await expect(editor).toBeFocused();
    await page.keyboard.type('# Motion');
    await editor.evaluate((element) => {
      const clipboard = new DataTransfer();
      clipboard.setData('text/plain', '\n\nA test document.');
      element.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData: clipboard, bubbles: true }),
      );
    });
    await page.keyboard.press('Control+s');
    await expect
      .poll(async () =>
        page.evaluate(async () => {
          const fields = await window.kbase.fieldList();
          if (!fields.ok || !fields.data[0]) return '';
          const chapters = await window.kbase.chapterList(fields.data[0].uuid);
          if (!chapters.ok || !chapters.data[0]) return '';
          const details = await window.kbase.detailList(chapters.data[0].uuid);
          return details.ok ? details.data[0]?.content : '';
        }),
      )
      .toBe('# Motion\n\nA test document.');
    const chapterPanel = page.getByTestId('chapter-panel');
    await chapterPanel.getByTitle('Add tag').click();
    await chapterPanel.getByRole('textbox', { name: 'Add tag' }).fill('Mechanics');
    await page.keyboard.press('Enter');
    await expect(
      chapterPanel.getByRole('button', { name: 'Mechanics', exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId('elaboration-panel').getByTitle('Add tag')).toHaveCount(0);
    await editor.click();
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText('# Heading\n\n**bold**\n\nEnd');
    await page.keyboard.press('Control+End');
    await page.getByTestId('mode-live').click();
    await expect(editor).toContainText('Heading');
    await expect(editor).not.toContainText('# Heading');
    await expect(editor).not.toContainText('**bold**');
    await page.getByTestId('mode-raw').click();
    await expect(editor).toContainText('# Heading');
    await expect(editor).toContainText('**bold**');
    const elaboration = page.getByTestId('elaboration-panel');
    const search = page.getByTestId('detail-filter');
    await page.keyboard.press('Control+f');
    await expect(search).toBeFocused();
    await search.fill('bold');
    await expect(page.getByTestId('match-count')).toHaveText('1 / 1');
    await expect(editor.locator('.kb-match-active')).toHaveText('bold');
    await elaboration.getByRole('button', { name: 'Replace', exact: true }).click();
    await elaboration.getByRole('textbox', { name: 'Replacement text' }).fill('strong');
    await elaboration.getByRole('button', { name: 'Replace current match' }).click();
    await expect(editor).toContainText('**strong**');
    await elaboration.getByRole('button', { name: 'Clear input' }).first().click();
    await expect(search).toHaveValue('');
    const fieldFilter = page.getByTestId('field-filter');
    await fieldFilter.fill('Science');
    await page.getByTestId('field-panel').getByRole('button', { name: 'Clear input' }).click();
    await expect(fieldFilter).toHaveValue('');
    await expect(page.getByTestId('toolbar-home')).toHaveAttribute(
      'title',
      'Home and recent databases',
    );
  } finally {
    await app.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('restores the last workspace and returns home safely', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'eprompter-session-'));
  const env = { ...process.env, EPROMPTER_TEST_USER_DATA: directory };
  let app = await electron.launch({ args: ['.'], env });
  try {
    let page = await app.firstWindow();
    await expect(page.getByTestId('welcome-view')).toBeVisible();
    const created = await page.evaluate(
      async (filePath) => {
        const db = await window.kbase.dbCreate({ filePath, name: 'Session test' });
        if (!db.ok) throw new Error(db.error.message);
        const field = await window.kbase.fieldCreate('Science');
        if (!field.ok) throw new Error(field.error.message);
        const chapter = await window.kbase.chapterCreate(field.data.uuid, 'Physics');
        if (!chapter.ok) throw new Error(chapter.error.message);
        const details = await window.kbase.detailList(chapter.data.uuid);
        if (!details.ok || !details.data[0]) throw new Error('Missing elaboration');
        await window.kbase.dbSaveLastSelection({
          fieldUuid: field.data.uuid,
          chapterUuid: chapter.data.uuid,
          detailUuid: details.data[0].uuid,
        });
        return details.data[0].uuid;
      },
      path.join(directory, 'session.kbase.db'),
    );
    await page.reload();
    await page.getByTestId('mode-raw').click();
    await page.getByTestId('field-filter').fill('Science');
    await page.locator('.cm-content').click();
    await page.keyboard.insertText('Saved on close');
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.close());
    await app.close();
    app = await electron.launch({ args: ['.'], env });
    page = await app.firstWindow();
    await expect(page.getByTestId('mode-raw')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('field-filter')).toHaveValue('Science');
    await expect(page.locator('.cm-content')).toContainText('Saved on close');
    const content = await page.evaluate((uuid) => window.kbase.detailGet(uuid), created);
    expect(content.ok && content.data.content).toBe('Saved on close');
    await page.getByTestId('toolbar-home').click();
    await expect(page.getByTestId('welcome-view')).toBeVisible();
    await app.close();
    app = await electron.launch({ args: ['.'], env });
    page = await app.firstWindow();
    await expect(page.getByTestId('welcome-view')).toBeVisible();
    await page.getByRole('button', { name: 'Session test' }).click();
    await expect(page.locator('.cm-content')).toContainText('Saved on close');
  } finally {
    await app.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test('keeps the listed shortcuts working while the editor is focused', async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'eprompter-shortcuts-'));
  const app = await electron.launch({
    args: ['.'],
    env: { ...process.env, EPROMPTER_TEST_USER_DATA: directory },
  });
  try {
    const page = await app.firstWindow();
    await page.evaluate(
      async (filePath) => {
        const db = await window.kbase.dbCreate({ filePath, name: 'Shortcut test' });
        if (!db.ok) throw new Error(db.error.message);
        const field = await window.kbase.fieldCreate('Science');
        if (!field.ok) throw new Error(field.error.message);
        const chapter = await window.kbase.chapterCreate(field.data.uuid, 'Physics');
        if (!chapter.ok) throw new Error(chapter.error.message);
        await window.kbase.dbSaveLastSelection({
          fieldUuid: field.data.uuid,
          chapterUuid: chapter.data.uuid,
          detailUuid: null,
        });
        await window.kbase.settingsUpdate({ autoSaveEnabled: false });
      },
      path.join(directory, 'shortcuts.kbase.db'),
    );
    await page.reload();
    const lines = page.locator('.cm-line');
    const text = ['line one', 'line two', 'line three'];
    await page.locator('.cm-content').click();
    await page.keyboard.insertText(text.join('\n'));
    await expect(lines).toHaveText(text);

    // Match navigation has to count the unsaved text.
    const matches = page.getByTestId('match-count');
    await page.getByTestId('detail-filter').fill('line');
    await expect(matches).toHaveText('1 / 3');
    await lines.nth(1).click();
    await page.keyboard.press('Meta+g');
    await expect(matches).toHaveText('2 / 3');
    await page.keyboard.press('Meta+Shift+G');
    await expect(matches).toHaveText('1 / 3');

    await page.keyboard.press('Control+s');
    await expect(page.getByTestId('saved-indicator')).toBeVisible();
    await page.keyboard.press('Control+Shift+K');
    const search = page.getByTestId('global-search-dialog');
    await expect(search).toBeVisible();
    await expect(lines).toHaveText(text);
    await search.getByRole('button', { name: 'Close' }).click();

    await lines.nth(1).click();
    await page.keyboard.press('Control+Shift+F');
    const newField = page.getByRole('dialog', { name: 'New field name' });
    await expect(newField).toBeVisible();
    await newField.getByRole('button', { name: 'Cancel' }).click();
    await page.keyboard.press('Control+f');
    await expect(page.getByTestId('detail-filter')).toBeFocused();
    await expect(lines).toHaveText(text);
  } finally {
    await app.close();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
