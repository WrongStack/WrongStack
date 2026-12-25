export interface BrowserOpenInput {
  url?: string | undefined;
  width?: number | undefined;
  height?: number | undefined;
  trace?: boolean | undefined;
}

export interface BrowserNavigateInput {
  sessionId: string;
  url: string;
}

export interface BrowserSnapshotInput {
  sessionId: string;
}

export interface BrowserScreenshotInput {
  sessionId: string;
  fullPage?: boolean | undefined;
  selector?: string | undefined;
}

export interface BrowserSelectorInput {
  sessionId: string;
  selector: string;
}

export interface BrowserTypeInput extends BrowserSelectorInput {
  text?: string | undefined;
  secretEnv?: string | undefined;
}

export interface BrowserSelectInput extends BrowserSelectorInput {
  value: string;
}

export interface BrowserPressInput {
  sessionId: string;
  key: string;
}

export interface BrowserDragInput {
  sessionId: string;
  from: string;
  to: string;
}

export interface BrowserWaitInput {
  sessionId: string;
  selector?: string | undefined;
  timeoutMs?: number | undefined;
}

export interface BrowserEvaluateInput {
  sessionId: string;
  expression: string;
}

export interface BrowserUploadInput extends BrowserSelectorInput {
  files: string[];
}

export interface BrowserCloseInput {
  sessionId: string;
  tab?: boolean | undefined;
}

export const BROWSER_PARAMETER_DESCRIPTIONS: Readonly<Record<string, string>> = {
  sessionId: 'Owned browser session id returned by browser_open.',
  url: 'Absolute HTTP(S) URL. Private and localhost origins require an allowlist.',
  width: 'Viewport width in CSS pixels; defaults to the browser profile width.',
  height: 'Viewport height in CSS pixels; defaults to the browser profile height.',
  selector: 'Stable CSS or supported Playwright selector for the target element.',
  fullPage: 'Capture the entire scrollable page instead of only the viewport.',
  text: 'Literal text to enter. Do not use for credentials; use secretEnv instead.',
  value: 'Option value to select from the target select control.',
  key: 'Keyboard key or shortcut to send, such as Enter or Control+A.',
  from: 'Selector for the element to drag.',
  to: 'Selector for the destination element.',
  timeoutMs: 'Maximum wait time in milliseconds, capped at 30 seconds.',
  expression: 'JavaScript expression evaluated in the page; treat page code as arbitrary.',
  files: 'Project-local file paths to upload through the selected file input.',
};
