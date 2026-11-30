import { draftWorkflowTags, WORKFLOW_TAGS, type WorkflowTag } from '@wrongstack/webui-protocol';
import { Tags } from 'lucide-react';
import { Button } from '../ui/button.js';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu.js';

export function WorkflowTagsMenu({
  draft,
  disabled,
  label,
  onToggle,
}: {
  draft: string;
  disabled: boolean;
  label: string;
  onToggle: (tag: WorkflowTag) => void;
}) {
  const selected = draftWorkflowTags(draft);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="icon"
          variant={selected.length ? 'default' : 'outline'}
          className="h-[44px] w-[44px] shrink-0 rounded-md"
          disabled={disabled}
          aria-label={label}
          title={label}
        >
          <Tags className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top">
        {WORKFLOW_TAGS.map((tag) => (
          <DropdownMenuCheckboxItem
            key={tag}
            checked={selected.includes(tag)}
            onSelect={(event) => event.preventDefault()}
            onCheckedChange={() => onToggle(tag)}
          >
            {tag}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
