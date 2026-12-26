import { Search, X } from 'lucide-react';
import type { InputHTMLAttributes, Ref } from 'react';
import { cn } from './cn';

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  ref?: Ref<HTMLInputElement> | undefined;
}

export function Input({ className, ref, ...props }: InputProps) {
  return (
    <input
      ref={ref}
      className={cn(
        'h-9 w-full min-w-0 rounded-ds-sm border border-ds-border bg-ds-raised px-3 py-1.5',
        'text-[13px] text-ds-ink placeholder:text-ds-muted/75 shadow-ds-xs',
        'transition-[border-color,box-shadow,background-color] duration-150',
        'hover:border-ds-border-strong',
        'focus-visible:border-ds-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ds-accent',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}

export function SearchField({
  value,
  onChange,
  onClear,
  clearLabel = 'Clear search',
  className,
  inputClassName,
  ref,
  ...props
}: Omit<InputProps, 'value' | 'onChange'> & {
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  clearLabel?: string;
  inputClassName?: string;
}) {
  return (
    <div
      className={cn(
        'flex h-9 min-w-0 items-center gap-2 rounded-ds-sm border border-ds-border bg-ds-raised px-2.5 shadow-ds-xs',
        'transition-[border-color,box-shadow] duration-150',
        'hover:border-ds-border-strong focus-within:border-ds-accent focus-within:ring-2 focus-within:ring-ds-accent/25',
        className,
      )}
    >
      <Search className="size-3.5 shrink-0 text-ds-muted" aria-hidden="true" />
      <input
        ref={ref}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={cn(
          'min-h-0 flex-1 border-0 bg-transparent p-0 text-[13px] text-ds-ink shadow-none outline-none',
          'placeholder:text-ds-muted/75 focus-visible:outline-none',
          inputClassName,
        )}
        {...props}
      />
      {value && onClear && (
        <button
          type="button"
          data-ds="true"
          aria-label={clearLabel}
          disabled={props.disabled || props.readOnly}
          onClick={(event) => {
            // Return focus before clearing removes this button from the tab order.
            event.currentTarget.parentElement?.querySelector('input')?.focus();
            onClear();
          }}
          className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-ds-xs text-ds-muted transition-colors hover:bg-ds-hover hover:text-ds-ink focus-visible:outline-2 focus-visible:outline-ds-accent disabled:cursor-not-allowed disabled:opacity-50"
        >
          <X className="size-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}
