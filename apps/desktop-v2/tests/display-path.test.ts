import { describe, expect, it } from 'vitest';
import { displayPath } from '../src/display-path';

describe('displayPath', () => {
  it('shows extended-length Windows roots in ordinary spelling', () => {
    expect(displayPath('\\\\?\\D:\\Codebox\\PROJECTS\\WrongStack')).toBe(
      'D:\\Codebox\\PROJECTS\\WrongStack',
    );
    expect(displayPath('\\\\?\\UNC\\server\\share\\repo')).toBe('\\\\server\\share\\repo');
    expect(displayPath('\\\\?\\unc\\server\\share')).toBe('\\\\server\\share');
  });

  it('leaves ordinary, POSIX and other prefixed paths as they are', () => {
    expect(displayPath('D:\\Codebox\\WrongStack')).toBe('D:\\Codebox\\WrongStack');
    expect(displayPath('/home/user/repo')).toBe('/home/user/repo');
    // A device path that is not a drive or UNC root keeps its prefix.
    expect(displayPath('\\\\?\\Volume{1234}\\repo')).toBe('\\\\?\\Volume{1234}\\repo');
  });
});
