import { describe, expect, it } from 'vitest';
import { useFileStore } from '../../src/stores/file-store.js';

const stub = (path: string) => ({
  path,
  name: path.split('/').pop()!,
  content: '',
  savedContent: '',
  language: 'typescript',
  dirty: false,
  isExternal: false,
});

describe('file-store hydrateFileFailed activeFilePath preservation (F3169)', () => {
  it('keeps activeFilePath on a dirty tab that is retained when hydration fails, while switching away when a pristine tab is removed', () => {
    useFileStore.setState((state) => ({
      ...state,
      openFiles: [stub('/proj/a.ts'), stub('/proj/b.ts')],
      activeFilePath: '/proj/b.ts',
      hydratingPaths: new Set(['/proj/a.ts', '/proj/b.ts']),
    }));
    useFileStore.getState().updateContent('/proj/b.ts', 'unsaved edit');
    useFileStore.getState().hydrateFileFailed('/proj/b.ts');

    expect(useFileStore.getState().openFiles.some((f) => f.path === '/proj/b.ts')).toBe(true);
    expect(useFileStore.getState().activeFilePath).toBe('/proj/b.ts');

    useFileStore.setState((state) => ({
      ...state,
      openFiles: [stub('/proj/a.ts'), stub('/proj/c.ts')],
      activeFilePath: '/proj/c.ts',
      hydratingPaths: new Set(['/proj/c.ts']),
    }));
    useFileStore.getState().hydrateFileFailed('/proj/c.ts');

    expect(useFileStore.getState().openFiles.some((f) => f.path === '/proj/c.ts')).toBe(false);
    expect(useFileStore.getState().activeFilePath).toBe('/proj/a.ts');
  });
});
