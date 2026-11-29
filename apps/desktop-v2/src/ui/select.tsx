import { Check, ChevronDown, ChevronUp } from 'lucide-react';
import { Select as SelectPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from './cn';

/**
 * A short, fixed list of choices (log levels, modes, small numeric steps). Radix Select has no
 * search and renders every option, so long or searchable lists (models, providers) stay on the
 * searchable popover. Item values are strings and never empty: map numbers in and out, and use
 * the placeholder for "nothing chosen".
 */
export const Select = SelectPrimitive.Root;
export const SelectGroup = SelectPrimitive.Group;
export const SelectValue = SelectPrimitive.Value;

/**
 * Radix opens the list on pointer-down and key-down and honours only its own `disabled`, so a
 * trigger inside a disabled `<fieldset>` (a form that is saving) still opened. Cancelling the
 * event first makes Radix skip its handler, as it does for any default-prevented event.
 */
const unlessDisabled =
  <E extends { currentTarget: Element; preventDefault(): void }>(own?: (event: E) => void) =>
  (event: E) => {
    own?.(event);
    if (event.currentTarget.matches(':disabled')) event.preventDefault();
  };

export function SelectTrigger({
  className,
  children,
  onPointerDown,
  onKeyDown,
  ...props
}: ComponentProps<typeof SelectPrimitive.Trigger>) {
  return (
    <SelectPrimitive.Trigger
      data-ds="true"
      onPointerDown={unlessDisabled(onPointerDown)}
      onKeyDown={unlessDisabled(onKeyDown)}
      className={cn(
        'inline-flex h-9 w-full min-w-0 cursor-pointer items-center justify-between gap-2',
        'rounded-ds-sm border border-ds-border bg-ds-raised px-3 py-1.5 text-left',
        'text-[13px] text-ds-ink shadow-ds-xs',
        'transition-[border-color,box-shadow,background-color] duration-150 motion-reduce:transition-none',
        'hover:border-ds-border-strong data-[state=open]:border-ds-accent',
        'focus-visible:border-ds-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ds-accent',
        'disabled:cursor-not-allowed disabled:opacity-50',
        'data-[placeholder]:text-ds-muted [&>span]:min-w-0 [&>span]:truncate',
        className,
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon asChild>
        <ChevronDown className="size-3.5 shrink-0 text-ds-muted" aria-hidden="true" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  );
}

export function SelectContent({
  className,
  children,
  position = 'popper',
  sideOffset = 4,
  ...props
}: ComponentProps<typeof SelectPrimitive.Content>) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        position={position}
        sideOffset={sideOffset}
        className={cn(
          'ds-popover-motion relative z-50 max-h-[min(360px,var(--radix-select-content-available-height))] min-w-[var(--radix-select-trigger-width)] overflow-hidden',
          'rounded-ds-md border border-ds-border bg-ds-overlay text-ds-ink shadow-ds-popover',
          className,
        )}
        {...props}
      >
        <SelectPrimitive.ScrollUpButton className="flex h-6 items-center justify-center text-ds-muted">
          <ChevronUp className="size-3.5" aria-hidden="true" />
        </SelectPrimitive.ScrollUpButton>
        <SelectPrimitive.Viewport className="p-1">{children}</SelectPrimitive.Viewport>
        <SelectPrimitive.ScrollDownButton className="flex h-6 items-center justify-center text-ds-muted">
          <ChevronDown className="size-3.5" aria-hidden="true" />
        </SelectPrimitive.ScrollDownButton>
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  );
}

export function SelectItem({
  className,
  children,
  ...props
}: ComponentProps<typeof SelectPrimitive.Item>) {
  return (
    <SelectPrimitive.Item
      className={cn(
        'relative flex min-h-8 cursor-pointer select-none items-center gap-2 rounded-ds-sm py-1.5 pl-2.5 pr-8',
        'text-[13px] text-ds-ink outline-none',
        'data-[highlighted]:bg-ds-hover data-[state=checked]:font-medium',
        'data-[disabled]:cursor-not-allowed data-[disabled]:opacity-45',
        className,
      )}
      {...props}
    >
      <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
      <SelectPrimitive.ItemIndicator className="absolute right-2.5 inline-flex text-ds-accent">
        <Check className="size-3.5" aria-hidden="true" />
      </SelectPrimitive.ItemIndicator>
    </SelectPrimitive.Item>
  );
}

/** A group's heading inside the list (the group's items follow it). */
export function SelectLabel({ className, ...props }: ComponentProps<typeof SelectPrimitive.Label>) {
  return (
    <SelectPrimitive.Label
      className={cn(
        'px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-ds-muted',
        className,
      )}
      {...props}
    />
  );
}

export function SelectSeparator({
  className,
  ...props
}: ComponentProps<typeof SelectPrimitive.Separator>) {
  return (
    <SelectPrimitive.Separator
      className={cn('my-1 h-px bg-ds-border-subtle', className)}
      {...props}
    />
  );
}
