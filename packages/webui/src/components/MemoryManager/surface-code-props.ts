/** What a project surface passes the WebUI's code editor (the Loom YAML tab). */
export interface SurfaceCodeProps {
  value: string;
  onChange(value: string): void;
  language: 'yaml' | 'markdown';
  readOnly?: boolean | undefined;
}
