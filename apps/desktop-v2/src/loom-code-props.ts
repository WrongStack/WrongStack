/** What the Loom surface passes its code editor (YAML and prompts). */
export interface LoomCodeProps {
  value: string;
  onChange(value: string): void;
  language: 'yaml' | 'markdown';
  readOnly?: boolean | undefined;
}
