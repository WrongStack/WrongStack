import {
  ChevronDown,
  FileCode2,
  GitCompareArrows,
  LayoutPanelLeft,
  Menu,
  PanelLeft,
  Plus,
  Search,
  Terminal,
} from 'lucide-react';
import { useState } from 'react';
import { useDesktopText } from './desktop-i18n';
import { usePaneLayout } from './pane-layout-context';
import { native } from './platform';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from './ui';
import type { DesktopController } from './useDesktop';
import type { WorkbenchExplorer } from './useWorkbenchExplorer';
import './workbench-menu.css';

export function WorkbenchMenu({
  vm,
  explorer,
}: {
  vm: DesktopController;
  explorer: WorkbenchExplorer;
}) {
  const { t } = useDesktopText();
  const layout = usePaneLayout();
  const [open, setOpen] = useState(false);
  const label = t('shortcutsView.group.desktop');
  const project = vm.currentProject?.id ?? vm.snapshot.projects[0]?.id;
  const sessionDisabled = !native || !project || vm.pending;

  return (
    <div className="workbench-menu">
      <DropdownMenu open={open} onOpenChange={setOpen} modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            data-ds="true"
            className="workbench-menu-trigger inline-flex h-7 items-center gap-1.5 rounded-ds-sm px-2 text-[12px] font-medium text-ds-ink transition-colors hover:bg-ds-hover data-[state=open]:bg-ds-active focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-accent"
            aria-label={label}
            onKeyDown={(event) => {
              if (!open && event.key === 'ArrowUp') {
                event.preventDefault();
                setOpen(true);
              }
            }}
          >
            <span>{label}</span>
            <ChevronDown
              className="workbench-menu-caret text-ds-muted transition-transform duration-150 [[data-state=open]_&]:rotate-180"
              size={13}
              aria-hidden="true"
            />
            <Menu className="workbench-menu-icon" size={14} aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="min-w-[272px]" aria-label={label}>
          <DropdownMenuItem
            onSelect={() => {
              vm.setSearch('');
              vm.setDialog('palette');
            }}
          >
            <Search size={14} aria-hidden="true" />
            <span className="truncate">{t('explorer.findAnything')}</span>
            <DropdownMenuShortcut>Ctrl K</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuCheckboxItem
            checked={explorer.open}
            onCheckedChange={() => explorer.toggle()}
          >
            <PanelLeft size={14} aria-hidden="true" />
            <span className="truncate">{t('explorer.toggle')}</span>
            <DropdownMenuShortcut>Ctrl B</DropdownMenuShortcut>
          </DropdownMenuCheckboxItem>
          {layout && (
            <DropdownMenuItem onSelect={() => layout.showSettings()}>
              <LayoutPanelLeft size={14} aria-hidden="true" />
              <span className="truncate">{t('workspaceDialog.layout')}</span>
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={!project}
            onSelect={() => {
              if (project) vm.openProjectPage(project, 'files');
            }}
          >
            <FileCode2 size={14} aria-hidden="true" />
            <span className="truncate">{t('pages.files')}</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!project}
            onSelect={() => {
              if (project) vm.openProjectPage(project, 'changes');
            }}
          >
            <GitCompareArrows size={14} aria-hidden="true" />
            <span className="truncate">{t('pages.changes')}</span>
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={sessionDisabled} onSelect={() => vm.newSession(project)}>
            <Plus size={14} aria-hidden="true" />
            <span className="truncate">{t('topbar.newSession')}</span>
            <DropdownMenuShortcut>Ctrl N</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={sessionDisabled}
            onSelect={() => vm.newSession(project, 'terminal')}
          >
            <Terminal size={14} aria-hidden="true" />
            <span className="truncate">{t('paletteActions.newTerminal')}</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
