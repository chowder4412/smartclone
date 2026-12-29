import React, { useEffect, useRef, useState } from 'react';
import smartcloneIcon from '../assets/smartclone-icon.png';

interface MenuAction {
  label: string;
  shortcut?: string;
  disabled?: boolean;
  onClick?: () => void;
  separator?: boolean;
}

interface MenuBarProps {
  canPauseOrStop: boolean;
  isPaused: boolean;
  hasProject: boolean;
  onNewProject: () => void;
  onOpenBaseFolder: () => void;
  onSaveProject: () => void;
  onOpenOptions: () => void;
  onPauseResume: () => void;
  onStopMirror: () => void;
  onToggleLogPanel: () => void;
  onRefreshTree: () => void;
  onToggleSidebar: () => void;
  onCheckForUpdates: () => void;
  onShowAbout: () => void;
  onExit: () => void;
}

export const MenuBar: React.FC<MenuBarProps> = ({
  canPauseOrStop,
  isPaused,
  hasProject,
  onNewProject,
  onOpenBaseFolder,
  onSaveProject,
  onOpenOptions,
  onPauseResume,
  onStopMirror,
  onToggleLogPanel,
  onRefreshTree,
  onToggleSidebar,
  onCheckForUpdates,
  onShowAbout,
  onExit,
}) => {
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (barRef.current && !barRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, []);

  const menus: Record<string, MenuAction[]> = {
    File: [
      { label: 'New project', shortcut: 'Ctrl+N', onClick: onNewProject },
      { label: 'Browse base folder...', onClick: onOpenBaseFolder },
      { label: 'Save project', shortcut: 'Ctrl+S', disabled: !hasProject, onClick: onSaveProject },
      { label: '', separator: true },
      { label: 'Exit', shortcut: 'Alt+F4', onClick: onExit },
    ],
    Preferences: [
      { label: 'Set mirror options...', onClick: onOpenOptions },
      { label: 'Refresh project tree', onClick: onRefreshTree },
    ],
    Mirror: [
      {
        label: isPaused ? 'Resume transfer' : 'Pause transfer',
        disabled: !canPauseOrStop,
        onClick: onPauseResume,
      },
      {
        label: 'Cancel / Stop mirror',
        disabled: !canPauseOrStop,
        onClick: onStopMirror,
      },
    ],
    Log: [
      { label: 'Toggle live log viewer', onClick: onToggleLogPanel },
    ],
    Window: [
      { label: 'Toggle folder sidebar', onClick: onToggleSidebar },
      { label: 'Refresh directory tree', onClick: onRefreshTree },
    ],
    Help: [
      { label: 'Check for Updates...', onClick: onCheckForUpdates },
      { label: '', separator: true },
      { label: 'About SmartClone...', onClick: onShowAbout },
    ],
  };

  return (
    <div className="menubar" ref={barRef}>
      <img
        src={smartcloneIcon}
        alt="SmartClone"
        style={{ width: 16, height: 16, marginLeft: 4, marginRight: 6, objectFit: 'contain' }}
      />
      {Object.entries(menus).map(([name, items]) => {
        const isOpen = openMenu === name;
        return (
          <div className="menu-item-wrapper" key={name}>
            <button
              type="button"
              className={`menu-trigger ${isOpen ? 'open' : ''}`}
              onClick={() => setOpenMenu(isOpen ? null : name)}
              onMouseEnter={() => {
                if (openMenu) setOpenMenu(name);
              }}
            >
              {name}
            </button>
            {isOpen && (
              <div className="menu-dropdown">
                {items.map((item, idx) =>
                  item.separator ? (
                    <div key={`sep-${idx}`} className="menu-separator" />
                  ) : (
                    <button
                      key={item.label}
                      type="button"
                      className="menu-dropdown-item"
                      disabled={item.disabled}
                      onClick={() => {
                        setOpenMenu(null);
                        item.onClick?.();
                      }}
                    >
                      <span>{item.label}</span>
                      {item.shortcut && (
                        <span style={{ fontSize: 11, opacity: 0.7 }}>{item.shortcut}</span>
                      )}
                    </button>
                  )
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
