import fs from 'node:fs';
import path from 'node:path';
import { err, ok, type Result } from '../../shared/errors';
import type { SessionState } from '../../shared/types';

const defaults: SessionState = {
  databasePath: null,
  home: true,
  editorMode: null,
  fieldFilter: '',
  chapterFilter: '',
  detailFilter: '',
  windowBounds: null,
  maximized: false,
  zoomLevel: 0,
};

export class SessionStore {
  private readonly filePath: string;

  constructor(configDir: string) {
    this.filePath = path.join(configDir, 'session.json');
  }

  exists(): boolean {
    return fs.existsSync(this.filePath);
  }

  get(): SessionState {
    try {
      const data = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Partial<SessionState>;
      const bounds = data.windowBounds;
      return {
        databasePath: typeof data.databasePath === 'string' ? data.databasePath : null,
        home: typeof data.home === 'boolean' ? data.home : true,
        editorMode:
          data.editorMode && ['live', 'raw', 'rendered'].includes(data.editorMode)
            ? data.editorMode
            : null,
        fieldFilter: typeof data.fieldFilter === 'string' ? data.fieldFilter : '',
        chapterFilter: typeof data.chapterFilter === 'string' ? data.chapterFilter : '',
        detailFilter: typeof data.detailFilter === 'string' ? data.detailFilter : '',
        windowBounds:
          bounds &&
          [bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite) &&
          bounds.width >= 900 &&
          bounds.height >= 640
            ? bounds
            : null,
        maximized: data.maximized === true,
        zoomLevel:
          typeof data.zoomLevel === 'number' && Number.isFinite(data.zoomLevel)
            ? data.zoomLevel
            : 0,
      };
    } catch {
      return { ...defaults };
    }
  }

  update(patch: Partial<SessionState>): Result<SessionState> {
    const next = { ...this.get(), ...patch };
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const temporary = `${this.filePath}.tmp`;
      fs.writeFileSync(temporary, JSON.stringify(next, null, 2), 'utf8');
      fs.renameSync(temporary, this.filePath);
      return ok(next);
    } catch (error) {
      return err('IO_ERROR', `Could not save session: ${String(error)}`);
    }
  }
}
