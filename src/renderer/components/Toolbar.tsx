import {
  Database,
  Search,
  Upload,
  Download,
  Archive,
  Settings,
  House,
  CircleHelp,
} from 'lucide-react';

interface Props {
  active: boolean;
  onHome: () => void;
  onSearch: () => void;
  onImport: () => void;
  onExport: () => void;
  onBackup: () => void;
  onDatabase: () => void;
  onSettings: () => void;
  onHelp: () => void;
}

export default function Toolbar(props: Props) {
  const actions = [
    {
      id: 'home',
      label: 'Home',
      tooltip: 'Home and recent databases',
      icon: House,
      run: props.onHome,
    },
    {
      id: 'search',
      label: 'Search',
      tooltip: 'Search the entire database',
      icon: Search,
      run: props.onSearch,
      needsDatabase: true,
    },
    {
      id: 'import',
      label: 'Import',
      tooltip: 'Import an archive',
      icon: Upload,
      run: props.onImport,
      needsDatabase: true,
    },
    {
      id: 'export',
      label: 'Export',
      tooltip: 'Export an archive',
      icon: Download,
      run: props.onExport,
      needsDatabase: true,
    },
    {
      id: 'backup',
      label: 'Backup',
      tooltip: 'Manage backups',
      icon: Archive,
      run: props.onBackup,
      needsDatabase: true,
    },
    {
      id: 'database',
      label: 'Database',
      tooltip: 'Manage databases',
      icon: Database,
      run: props.onDatabase,
    },
    {
      id: 'settings',
      label: 'Settings',
      tooltip: 'Open settings',
      icon: Settings,
      run: props.onSettings,
    },
    {
      id: 'help',
      label: 'Help',
      tooltip: 'Help and keyboard shortcuts (F1)',
      icon: CircleHelp,
      run: props.onHelp,
    },
  ];
  return (
    <aside
      className="sidebar-toolbar"
      role="toolbar"
      aria-label="Application toolbar"
      aria-orientation="vertical"
    >
      {actions.map(({ id, label, tooltip, icon: Icon, run, needsDatabase }) => (
        <button
          key={id}
          type="button"
          className="sidebar-button"
          title={tooltip}
          aria-label={label}
          disabled={needsDatabase && !props.active}
          onClick={run}
          data-testid={`toolbar-${id}`}
        >
          <Icon size={20} aria-hidden="true" />
        </button>
      ))}
    </aside>
  );
}
