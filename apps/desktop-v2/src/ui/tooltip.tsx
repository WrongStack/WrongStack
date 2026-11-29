import { Tooltip as TooltipPrimitive } from 'radix-ui';
import {
  type ComponentProps,
  cloneElement,
  createContext,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useContext,
} from 'react';
import { cn } from './cn';

const TooltipProviderContext = createContext(false);

export function TooltipProvider({
  children,
  ...props
}: ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipProviderContext.Provider value={true}>
      <TooltipPrimitive.Provider {...props}>{children}</TooltipPrimitive.Provider>
    </TooltipProviderContext.Provider>
  );
}

export const Tooltip = TooltipPrimitive.Root;
export const TooltipTrigger = TooltipPrimitive.Trigger;

export function TooltipContent({
  className,
  sideOffset = 6,
  collisionPadding = 10,
  children,
  ...props
}: ComponentProps<typeof TooltipPrimitive.Content>) {
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn(
          'ds-tooltip-motion z-50 inline-flex max-w-[260px] items-center gap-2',
          'rounded-ds-sm border border-ds-border bg-ds-overlay px-2.5 py-1.5',
          'text-[12px] font-medium leading-snug text-ds-ink shadow-ds-popover',
          'select-none pointer-events-none',
          className,
        )}
        {...props}
      >
        {children}
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  );
}

/**
 * Convenience wrapper for attaching a crisp Radix tooltip (with optional shortcut chip)
 * to any interactive control. Safely renders children directly when mounted outside a
 * `TooltipProvider` (such as isolated component unit tests).
 */
export function TooltipHint({
  label,
  shortcut,
  side = 'bottom',
  align = 'center',
  disabled = false,
  children,
}: {
  label: ReactNode;
  shortcut?: string | undefined;
  side?: 'top' | 'right' | 'bottom' | 'left';
  align?: 'start' | 'center' | 'end';
  disabled?: boolean;
  children: ReactNode;
}) {
  const hasProvider = useContext(TooltipProviderContext);
  if (disabled || !label) return <>{children}</>;
  if (!hasProvider) {
    if (typeof label === 'string' && isValidElement(children)) {
      const element = children as ReactElement<{ title?: string }>;
      return element.props.title === undefined ? cloneElement(element, { title: label }) : element;
    }
    return <>{children}</>;
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side} align={align}>
        <span>{label}</span>
        {shortcut && <kbd className="ds-kbd">{shortcut}</kbd>}
      </TooltipContent>
    </Tooltip>
  );
}
