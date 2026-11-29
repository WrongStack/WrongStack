import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DesktopStatusBar } from '../src/DesktopStatusBar';

const projectPath = 'D:\\Codebox\\PROJECTS\\WrongStack';
const networkPath = '\\\\server\\share\\WrongStack';

describe('desktop status bar project path', () => {
  it.each([
    ['extended drive path', `\\\\?\\${projectPath}`, projectPath],
    ['extended UNC path', '\\\\?\\UNC\\server\\share\\WrongStack', networkPath],
    ['plain drive path', projectPath, projectPath],
    ['plain UNC path', networkPath, networkPath],
    ['POSIX path', '/home/user/WrongStack', '/home/user/WrongStack'],
  ])('displays a readable label and tooltip for a %s', (_kind, root, label) => {
    const markup = renderToStaticMarkup(
      createElement(DesktopStatusBar, {
        project: { id: 'project', name: 'WrongStack', root, createdAt: 0 },
        connected: true,
        liveCount: 0,
        onShowLive: () => {},
      }),
    );

    expect(markup).toContain(`<span>${label}</span>`);
    expect(markup).toContain(`title="${label}"`);
  });
});
