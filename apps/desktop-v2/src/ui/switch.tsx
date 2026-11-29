import { Switch as SwitchPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from './cn';

export function Switch({ className, ...props }: ComponentProps<typeof SwitchPrimitive.Root>) {
  return (
    <SwitchPrimitive.Root
      data-ds="true"
      className={cn(
        'peer inline-flex h-[22px] w-[38px] shrink-0 cursor-pointer items-center rounded-ds-pill',
        'border border-[color-mix(in_oklab,var(--text)_26%,var(--border))] bg-[color-mix(in_oklab,var(--text)_8%,var(--raised))] p-[2px]',
        'transition-[background-color,border-color,box-shadow] duration-150 ease-out',
        'hover:border-ds-border-strong',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-accent',
        'disabled:cursor-not-allowed disabled:opacity-45',
        'data-[state=checked]:border-ds-accent data-[state=checked]:bg-ds-accent',
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        className={cn(
          'pointer-events-none block size-4 rounded-ds-pill shadow-ds-xs',
          'bg-[color-mix(in_oklab,var(--text)_78%,var(--base))]',
          'transition-[transform,background-color] duration-150 ease-out',
          'data-[state=checked]:translate-x-4 data-[state=checked]:bg-ds-accent-fg',
        )}
      />
    </SwitchPrimitive.Root>
  );
}
