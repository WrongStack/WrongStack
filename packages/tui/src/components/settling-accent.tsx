import type React from 'react';
import { useEffect, useState } from 'react';
import { Text } from '../ink.js';
import { useMotionStatic } from '../motion.js';
import { theme } from '../theme.js';
import { mixHexColors } from '../theme-utils.js';

// A brief, low-contrast change in emphasis, never a blink or a layout shift.
const EMPHASIS = [0.35, 0.18, 0.08, 0.025, 0] as const;
const FRAME_MS = 60;
const HEX_COLOR = /^#(?:[\da-f]{3}|[\da-f]{6})$/iu;

/** A one-shot cue on mount. Keep it on a text leaf so it never redraws a whole panel. */
export function SettlingAccent({
  children,
  color,
}: {
  children: string;
  color: string;
}): React.ReactElement {
  const motionStatic = useMotionStatic();
  const [frame, setFrame] = useState(0);
  const animate = !motionStatic && HEX_COLOR.test(theme.textPrimary) && HEX_COLOR.test(color);
  const weight = animate ? (EMPHASIS[frame] ?? 0) : 0;

  useEffect(() => {
    if (!weight) return;
    const timer = setTimeout(() => setFrame((value) => value + 1), FRAME_MS);
    return () => clearTimeout(timer);
  }, [weight]);

  return (
    <Text bold color={weight ? mixHexColors(theme.textPrimary, color, weight) : color}>
      {children}
    </Text>
  );
}
