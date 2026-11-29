import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import type { ButtonHTMLAttributes, Ref } from 'react';
import { cn } from './cn';

export const buttonVariants = cva(
  [
    'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap font-medium',
    'transition-[background-color,border-color,color,box-shadow,transform] duration-150 ease-out motion-reduce:transition-none',
    'select-none cursor-pointer',
    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ds-accent',
    'disabled:cursor-default disabled:opacity-45',
    'enabled:active:scale-[0.985] motion-reduce:enabled:active:scale-100',
    '[&_svg]:pointer-events-none [&_svg]:shrink-0',
  ].join(' '),
  {
    variants: {
      variant: {
        primary: [
          'border border-transparent bg-ds-accent text-ds-accent-fg shadow-ds-xs',
          'enabled:hover:bg-[color-mix(in_oklab,var(--accent)_90%,var(--text))]',
          'disabled:bg-ds-raised disabled:border-ds-border disabled:text-ds-subtle disabled:opacity-100 disabled:shadow-none',
          'aria-[disabled=true]:bg-ds-raised aria-[disabled=true]:border-ds-border aria-[disabled=true]:text-ds-subtle aria-[disabled=true]:shadow-none aria-[disabled=true]:cursor-default aria-[disabled=true]:hover:bg-ds-raised',
        ].join(' '),
        secondary: [
          'border border-ds-border bg-ds-raised text-ds-ink shadow-ds-xs',
          'enabled:hover:border-ds-border-strong enabled:hover:bg-ds-overlay',
        ].join(' '),
        outline: [
          'border border-ds-border bg-transparent text-ds-ink',
          'enabled:hover:border-ds-border-strong enabled:hover:bg-ds-hover',
        ].join(' '),
        ghost: [
          'border border-transparent bg-transparent text-ds-muted',
          'enabled:hover:bg-ds-hover enabled:hover:text-ds-ink',
        ].join(' '),
        subtle: [
          'border border-ds-accent-border bg-ds-accent-soft text-ds-accent-ink',
          'enabled:hover:bg-[color-mix(in_oklab,var(--accent)_18%,var(--base))]',
        ].join(' '),
        danger: [
          'border border-[color-mix(in_oklab,var(--danger)_36%,transparent)] bg-ds-danger-soft text-ds-danger',
          'enabled:hover:bg-[color-mix(in_oklab,var(--danger)_18%,transparent)] enabled:hover:border-ds-danger',
        ].join(' '),
        'danger-solid': [
          'border border-transparent bg-ds-danger text-white shadow-ds-xs',
          'hover:bg-[color-mix(in_oklab,var(--danger)_88%,black)]',
        ].join(' '),
        icon: [
          'border border-transparent bg-transparent text-ds-muted',
          'hover:bg-ds-hover hover:text-ds-ink',
          'data-[state=open]:bg-ds-active data-[state=open]:text-ds-ink',
        ].join(' '),
      },
      size: {
        xs: 'h-7 px-2.5 text-[11.5px] rounded-ds-sm',
        sm: 'h-8 px-3 text-[12.5px] rounded-ds-sm',
        md: 'h-9 px-3.5 text-[13px] rounded-ds-md',
        lg: 'h-10 px-4 text-[13.5px] rounded-ds-md',
        'icon-xs': 'size-6 rounded-ds-sm p-0',
        'icon-sm': 'size-7 rounded-ds-sm p-0',
        'icon-md': 'size-8 rounded-ds-sm p-0',
      },
    },
    defaultVariants: {
      variant: 'secondary',
      size: 'md',
    },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean | undefined;
  ref?: Ref<HTMLButtonElement> | undefined;
}

export function Button({
  className,
  variant,
  size,
  asChild = false,
  type = 'button',
  ref,
  ...props
}: ButtonProps) {
  const Comp = asChild ? Slot.Root : 'button';
  return (
    <Comp
      ref={ref}
      data-ds="true"
      data-variant={variant ?? 'secondary'}
      type={asChild ? undefined : type}
      className={cn(buttonVariants({ variant, size }), className)}
      {...props}
    />
  );
}
