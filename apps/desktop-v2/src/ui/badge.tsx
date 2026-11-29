import { cva, type VariantProps } from 'class-variance-authority';
import type { HTMLAttributes } from 'react';
import { cn } from './cn';

export const badgeVariants = cva(
  'inline-flex items-center gap-1.5 rounded-ds-pill border px-2 py-0.5 text-[11px] font-medium leading-tight tabular-nums whitespace-nowrap',
  {
    variants: {
      tone: {
        neutral: 'border-ds-border-subtle bg-ds-raised text-ds-muted',
        accent: 'border-ds-accent-border bg-ds-accent-soft text-ds-accent-ink',
        success:
          'border-[color-mix(in_oklab,hsl(var(--ws-success))_32%,transparent)] bg-[color-mix(in_oklab,hsl(var(--ws-success))_12%,transparent)] text-ds-success',
        warning:
          'border-[color-mix(in_oklab,hsl(var(--ws-warning))_36%,transparent)] bg-[color-mix(in_oklab,hsl(var(--ws-warning))_13%,transparent)] text-ds-warning',
        danger:
          'border-[color-mix(in_oklab,var(--danger)_36%,transparent)] bg-ds-danger-soft text-ds-danger',
        info: 'border-[color-mix(in_oklab,hsl(var(--ws-info))_34%,transparent)] bg-[color-mix(in_oklab,hsl(var(--ws-info))_12%,transparent)] text-ds-info',
      },
    },
    defaultVariants: {
      tone: 'neutral',
    },
  },
);

export interface BadgeProps
  extends HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {
  dot?: boolean;
}

export function Badge({ className, tone, dot = false, children, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ tone }), className)} {...props}>
      {dot && <span aria-hidden="true" className="size-1.5 rounded-ds-pill bg-current" />}
      {children}
    </span>
  );
}
