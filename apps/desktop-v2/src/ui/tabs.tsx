import { cva, type VariantProps } from 'class-variance-authority';
import { Tabs as TabsPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from './cn';

export const Tabs = TabsPrimitive.Root;

const tabsListVariants = cva('inline-flex items-center', {
  variants: {
    variant: {
      segmented:
        'gap-1 rounded-ds-md border border-ds-border-subtle bg-ds-sunken p-1 text-ds-muted',
      underline: 'gap-1 border-b border-ds-border-subtle text-ds-muted',
    },
  },
  defaultVariants: {
    variant: 'segmented',
  },
});

const tabsTriggerVariants = cva(
  [
    'inline-flex cursor-pointer select-none items-center justify-center gap-1.5 whitespace-nowrap font-medium',
    'transition-[background-color,color,box-shadow,border-color] duration-150 ease-out motion-reduce:transition-none',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-accent',
    'disabled:pointer-events-none disabled:opacity-45',
  ].join(' '),
  {
    variants: {
      variant: {
        segmented: [
          'min-h-7 rounded-ds-sm px-2.5 py-1 text-[12.5px] text-[color-mix(in_oklab,var(--text)_72%,var(--base))]',
          'hover:text-ds-ink',
          'data-[state=active]:bg-ds-overlay data-[state=active]:text-ds-ink data-[state=active]:shadow-ds-xs',
          'data-[state=active]:ring-1 data-[state=active]:ring-ds-border-subtle',
        ].join(' '),
        underline: [
          'relative min-h-8 px-3 py-1.5 text-[12.5px] text-ds-muted',
          'hover:text-ds-ink',
          'data-[state=active]:text-ds-ink data-[state=active]:shadow-[inset_0_-2px_0_var(--accent)]',
        ].join(' '),
      },
    },
    defaultVariants: {
      variant: 'segmented',
    },
  },
);

export function TabsList({
  className,
  variant,
  ...props
}: ComponentProps<typeof TabsPrimitive.List> & VariantProps<typeof tabsListVariants>) {
  return <TabsPrimitive.List className={cn(tabsListVariants({ variant }), className)} {...props} />;
}

export function TabsTrigger({
  className,
  variant,
  ...props
}: ComponentProps<typeof TabsPrimitive.Trigger> & VariantProps<typeof tabsTriggerVariants>) {
  return (
    <TabsPrimitive.Trigger
      data-ds="true"
      className={cn(tabsTriggerVariants({ variant }), className)}
      {...props}
    />
  );
}

export function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      className={cn(
        'outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-accent',
        className,
      )}
      {...props}
    />
  );
}
