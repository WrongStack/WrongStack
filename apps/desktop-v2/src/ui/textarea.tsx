import type { Ref, TextareaHTMLAttributes } from 'react';
import { cn } from './cn';

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  ref?: Ref<HTMLTextAreaElement> | undefined;
}

/** A multi-line field with the same edge, focus ring and type as `Input`. */
export function Textarea({ className, ref, ...props }: TextareaProps) {
  return (
    <textarea
      ref={ref}
      className={cn(
        'min-h-20 w-full min-w-0 resize-y rounded-ds-sm border border-ds-border bg-ds-raised px-3 py-2',
        'text-[13px] leading-relaxed text-ds-ink placeholder:text-ds-muted/75 shadow-ds-xs',
        'transition-[border-color,box-shadow,background-color] duration-150 motion-reduce:transition-none',
        'hover:border-ds-border-strong',
        'focus-visible:border-ds-accent focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ds-accent',
        'disabled:cursor-not-allowed disabled:opacity-50',
        className,
      )}
      {...props}
    />
  );
}
