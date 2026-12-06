import { Check } from 'lucide-react';
import { DropdownMenu as DropdownMenuPrimitive } from 'radix-ui';
import type { ComponentProps, HTMLAttributes } from 'react';
import { cn } from './cn';

export const DropdownMenu = DropdownMenuPrimitive.Root;
export const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger;
export const DropdownMenuGroup = DropdownMenuPrimitive.Group;
export const DropdownMenuSub = DropdownMenuPrimitive.Sub;
export const DropdownMenuRadioGroup = DropdownMenuPrimitive.RadioGroup;

export function DropdownMenuContent({
  className,
  sideOffset = 6,
  collisionPadding = { top: 8, right: 10, bottom: 36, left: 10 },
  ...props
}: ComponentProps<typeof DropdownMenuPrimitive.Content>) {
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn(
          'ds-popover-motion z-50 min-w-[220px] max-h-[calc(100dvh-56px)] overflow-y-auto',
          'rounded-ds-md border border-ds-border bg-ds-overlay p-1 text-ds-ink shadow-ds-popover',
          'outline-none',
          className,
        )}
        {...props}
      />
    </DropdownMenuPrimitive.Portal>
  );
}

export function DropdownMenuItem({
  className,
  inset,
  ...props
}: ComponentProps<typeof DropdownMenuPrimitive.Item> & { inset?: boolean }) {
  return (
    <DropdownMenuPrimitive.Item
      className={cn(
        'relative flex min-h-8 cursor-pointer select-none items-center gap-2.5 rounded-ds-sm px-2.5 py-1.5',
        'text-[12.5px] leading-snug text-ds-ink outline-none',
        'transition-colors duration-100',
        'data-[highlighted]:bg-ds-accent-soft data-[highlighted]:text-ds-accent-ink',
        'data-[disabled]:pointer-events-none data-[disabled]:opacity-40',
        '[&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-ds-muted data-[highlighted]:[&_svg]:text-ds-accent-ink',
        inset && 'pl-8',
        className,
      )}
      {...props}
    />
  );
}

export function DropdownMenuCheckboxItem({
  className,
  children,
  checked,
  ...props
}: ComponentProps<typeof DropdownMenuPrimitive.CheckboxItem>) {
  return (
    <DropdownMenuPrimitive.CheckboxItem
      className={cn(
        'relative flex min-h-8 cursor-pointer select-none items-center gap-2.5 rounded-ds-sm px-2.5 py-1.5',
        'text-[12.5px] leading-snug text-ds-ink outline-none',
        'transition-colors duration-100',
        'data-[highlighted]:bg-ds-accent-soft data-[highlighted]:text-ds-accent-ink',
        'data-[state=checked]:font-medium',
        'data-[disabled]:pointer-events-none data-[disabled]:opacity-40',
        '[&_svg]:size-3.5 [&_svg]:shrink-0 [&_svg]:text-ds-muted data-[highlighted]:[&_svg]:text-ds-accent-ink',
        'has-[kbd]:[&>kbd]:order-last',
        className,
      )}
      checked={checked}
      {...props}
    >
      {children}
      <DropdownMenuPrimitive.ItemIndicator className="ml-auto inline-flex shrink-0 items-center text-ds-accent [[data-state=checked]:has(kbd)_&]:ml-0">
        <Check className="size-3.5" aria-hidden="true" />
      </DropdownMenuPrimitive.ItemIndicator>
    </DropdownMenuPrimitive.CheckboxItem>
  );
}

export function DropdownMenuLabel({
  className,
  inset,
  ...props
}: ComponentProps<typeof DropdownMenuPrimitive.Label> & { inset?: boolean }) {
  return (
    <DropdownMenuPrimitive.Label
      className={cn(
        'px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-ds-muted',
        inset && 'pl-8',
        className,
      )}
      {...props}
    />
  );
}

export function DropdownMenuSeparator({
  className,
  ...props
}: ComponentProps<typeof DropdownMenuPrimitive.Separator>) {
  return (
    <DropdownMenuPrimitive.Separator
      className={cn('-mx-1 my-1 h-px bg-ds-border-subtle', className)}
      {...props}
    />
  );
}

export function DropdownMenuShortcut({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return <kbd className={cn('ds-kbd ml-auto', className)} {...props} />;
}
