export interface ShortcutDef {
  id: string;
  label: string;
  keys: string;
  macKeys: string;
  category: string;
}

export const SHORTCUTS: readonly ShortcutDef[] = [
  { id: 'help', label: 'Help', keys: 'F1', macKeys: 'F1', category: 'Help' },
  {
    id: 'newField',
    label: 'New Field',
    keys: 'Ctrl+Shift+F',
    macKeys: 'Cmd+Shift+F',
    category: 'Create',
  },
  {
    id: 'newChapter',
    label: 'New Chapter',
    keys: 'Ctrl+Shift+C',
    macKeys: 'Cmd+Shift+C',
    category: 'Create',
  },
  { id: 'save', label: 'Save', keys: 'Ctrl+S', macKeys: 'Cmd+S', category: 'Edit' },
  { id: 'find', label: 'Find', keys: 'Ctrl+F', macKeys: 'Cmd+F', category: 'Edit' },
  { id: 'replace', label: 'Replace', keys: 'Ctrl+H', macKeys: 'Cmd+H', category: 'Edit' },
  {
    id: 'zoomIn',
    label: 'Zoom in',
    keys: 'Ctrl++ / Ctrl+=',
    macKeys: 'Cmd++ / Cmd+=',
    category: 'View',
  },
  { id: 'zoomOut', label: 'Zoom out', keys: 'Ctrl+-', macKeys: 'Cmd+-', category: 'View' },
  { id: 'nextMatch', label: 'Next Match', keys: 'F3', macKeys: 'Cmd+G', category: 'Edit' },
  {
    id: 'prevMatch',
    label: 'Previous Match',
    keys: 'Shift+F3',
    macKeys: 'Cmd+Shift+G',
    category: 'Edit',
  },
  {
    id: 'modeRendered',
    label: 'Rendered Mode',
    keys: 'Ctrl+1',
    macKeys: 'Cmd+1',
    category: 'View',
  },
  {
    id: 'modeLive',
    label: 'Live Mode',
    keys: 'Ctrl+2',
    macKeys: 'Cmd+2',
    category: 'View',
  },
  {
    id: 'modeRaw',
    label: 'Raw Mode',
    keys: 'Ctrl+3',
    macKeys: 'Cmd+3',
    category: 'View',
  },
  {
    id: 'globalSearch',
    label: 'Global Search',
    keys: 'Ctrl+Shift+K',
    macKeys: 'Cmd+Shift+K',
    category: 'Navigation',
  },
  {
    id: 'newDb',
    label: 'New Database',
    keys: 'Ctrl+N',
    macKeys: 'Cmd+N',
    category: 'Database',
  },
  {
    id: 'openDb',
    label: 'Open Database',
    keys: 'Ctrl+O',
    macKeys: 'Cmd+O',
    category: 'Database',
  },
  {
    id: 'settings',
    label: 'Settings',
    keys: 'Ctrl+,',
    macKeys: 'Cmd+,',
    category: 'Database',
  },
  {
    id: 'importArchive',
    label: 'Import Archive',
    keys: 'Ctrl+Shift+I',
    macKeys: 'Cmd+Shift+I',
    category: 'Archive',
  },
  {
    id: 'exportArchive',
    label: 'Export Archive',
    keys: 'Ctrl+Shift+E',
    macKeys: 'Cmd+Shift+E',
    category: 'Archive',
  },
  {
    id: 'backup',
    label: 'Create Backup',
    keys: 'Ctrl+Shift+B',
    macKeys: 'Cmd+Shift+B',
    category: 'Backup',
  },
  {
    id: 'focusFields',
    label: 'Focus Fields',
    keys: 'Alt+1',
    macKeys: 'Alt+1',
    category: 'Focus',
  },
  {
    id: 'focusChapters',
    label: 'Focus Chapters',
    keys: 'Alt+2',
    macKeys: 'Alt+2',
    category: 'Focus',
  },
  {
    id: 'focusElaboration',
    label: 'Focus Elaboration',
    keys: 'Alt+3',
    macKeys: 'Alt+3',
    category: 'Focus',
  },
] as const;
