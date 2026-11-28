import { useEffect, useRef } from 'react';
import { useStdin } from '../ink.js';
import { type MouseEventInfo, parseMouseEvents } from '../mouse.js';
import { subscribeTerminalReports } from '../terminal-reports.js';

export function useTerminalMouse(handler: (event: MouseEventInfo) => void, enabled = true): void {
  const { stdin } = useStdin();
  const latest = useRef({ handler, enabled });
  latest.current = { handler, enabled };

  // Keep the parser attached across focus and layout changes. A paste or a
  // pointer report can span several reads while a panel is being resized.
  useEffect(() => {
    if (!stdin) return;
    return subscribeTerminalReports(stdin, (report) => {
      if (!latest.current.enabled) return;
      for (const event of parseMouseEvents(report)) latest.current.handler(event);
    });
  }, [stdin]);
}
