import { Building2, Folder } from 'lucide-react';
import { useState } from 'react';
import { useDesktopText } from './desktop-i18n';
import { Button, Popover, PopoverContent, PopoverTrigger, TooltipHint } from './ui';
import type { DesktopController } from './useDesktop';
import './office-shortcut.css';

export function OfficeShortcut({ vm }: { vm: DesktopController }) {
  const { t } = useDesktopText();
  const [open, setOpen] = useState(false);
  const projects = vm.snapshot.projects;
  const project =
    vm.currentProject ??
    projects.find(({ id }) => id === vm.currentSession?.projectId) ??
    (projects.length === 1 ? projects[0] : undefined);
  const title = t('overview.links.office');
  const icon = <Building2 size={15} aria-hidden="true" />;
  const active = vm.section === 'project' && vm.projectPage === 'office';
  if (!projects.length) return null;
  if (project) {
    return (
      <TooltipHint label={title}>
        <Button
          variant="icon"
          size="icon-sm"
          className={`office-shortcut ${active ? 'bg-ds-accent-soft text-ds-accent-ink' : ''}`}
          aria-label={title}
          aria-current={active ? 'page' : undefined}
          onClick={() => vm.openProjectPage(project.id, 'office')}
        >
          {icon}
        </Button>
      </TooltipHint>
    );
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <TooltipHint label={title}>
        <PopoverTrigger asChild>
          <Button variant="icon" size="icon-sm" className="office-shortcut" aria-label={title}>
            {icon}
          </Button>
        </PopoverTrigger>
      </TooltipHint>
      <PopoverContent
        align="end"
        sideOffset={8}
        className="office-projects flex max-h-[min(400px,calc(100dvh-76px))] w-[min(272px,75vw)] flex-col overflow-hidden p-0"
      >
        <header className="border-b border-ds-border-subtle bg-ds-raised/80 px-3.5 py-2.5">
          <strong className="text-[12.5px] font-semibold text-ds-ink">{title}</strong>
        </header>
        <div className="flex flex-col gap-0.5 overflow-y-auto p-1.5">
          {projects.map(({ id, name }) => (
            <button
              type="button"
              data-ds="true"
              className="office-project flex min-h-9 min-w-0 items-center gap-2.5 rounded-ds-sm px-2.5 py-1.5 text-start text-[13px] text-ds-ink transition-colors hover:bg-ds-hover focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ds-accent"
              key={id}
              title={name}
              onClick={() => {
                setOpen(false);
                vm.openProjectPage(id, 'office');
              }}
            >
              <span
                className="flex size-6 shrink-0 items-center justify-center rounded-ds-sm bg-ds-accent-soft text-ds-accent"
                aria-hidden="true"
              >
                <Folder size={13} />
              </span>
              <span className="min-w-0 flex-1 truncate">{name}</span>
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
