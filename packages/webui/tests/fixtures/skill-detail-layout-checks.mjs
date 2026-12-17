import assert from 'node:assert/strict';
import path from 'node:path';
import { expect } from '@playwright/test';

const name = 'workspace-documentation-'.repeat(7).slice(0, -1);
const keyword = 'documentation-review-'.repeat(9);
const body = '# Review guide\n\nCheck documentation links and keyboard navigation.';
const file = `references/${keyword}.md`;

export async function checkSkillDetail({ page, check, openView, width, theme, output }) {
  const restore = await page.evaluateHandle(
    ({ name, keyword, body, file }) => {
      const { client, ui } = window.fixture;
      const send = client.send;
      const skillsState = ui.getState().skillsState;
      const skill = {
        name,
        description: 'Review workspace documentation.',
        version: '1.0.0',
        source: 'project',
        sourceUrl: '',
        ref: '',
        path: '/visual-fixture/SKILL.md',
        trigger: '',
        scope: [keyword],
      };
      ui.setState({
        skillsState: { ...skillsState, selectedSkill: skill, navHistory: [skill], historyIndex: 0 },
      });
      client.send = (message) => {
        if (message.type !== 'skills.content') return send.call(client, message);
        queueMicrotask(() =>
          client.emit({
            type: message.type,
            payload: {
              requestId: message.payload.requestId,
              name,
              body,
              path: skill.path,
              source: skill.source,
              relatedFiles: [file],
              references: [],
            },
          }),
        );
        return true;
      };
      return () => {
        client.send = send;
        ui.setState({ skillsState });
      };
    },
    { name, keyword, body, file },
  );
  try {
    const skill = await openView('skill');
    await check('Skill Detail wraps the name, keywords, and related file paths', async () => {
      const heading = skill.getByRole('heading', { name, exact: true });
      await expect(heading).toBeVisible();
      const size = await heading.evaluate((el) => ({
        width: el.clientWidth,
        content: el.scrollWidth,
      }));
      assert(size.content <= size.width + 1, 'Skill name fits without truncation');
      for (const locator of [
        skill.getByText(keyword, { exact: true }),
        skill.getByText(file, { exact: true }),
      ]) {
        await expect(locator).toBeVisible();
        const bounds = await locator.boundingBox();
        assert(
          bounds && bounds.x >= 0 && bounds.x + bounds.width <= width + 1,
          'Skill metadata fits the viewport',
        );
      }
      await expect(skill.getByRole('heading', { name: 'Review guide' })).toBeVisible();
      await page.screenshot({
        animations: 'disabled',
        path: path.join(output, `skill-detail-${theme}-${width}.png`),
      });
    });
    await check('Skill editor preview remains readable and retains the draft', async () => {
      await skill.getByRole('button', { name: 'Edit skill' }).press('Enter');
      const editor = skill.getByRole('textbox', { name: 'Skill content (markdown)...' });
      await expect(editor).toBeFocused();
      await editor.fill('# Draft review guide\n\nCheck the revised links.');
      const previewToggle = skill.getByRole('button', { name: 'Split view' });
      await previewToggle.press('Enter');
      const preview = skill.getByRole('heading', { name: 'Draft review guide' });
      await expect(preview).toBeVisible();
      await expect(editor).toHaveValue('# Draft review guide\n\nCheck the revised links.');
      const inputBox = await editor.boundingBox();
      const previewBox = await preview.boundingBox();
      assert(
        inputBox &&
          previewBox &&
          (width < 768
            ? previewBox.y >= inputBox.y + inputBox.height
            : previewBox.x >= inputBox.x + inputBox.width),
        'Preview stacks on mobile and sits alongside the editor on desktop',
      );
      await expect(previewToggle).toBeFocused();
      await expect(previewToggle).toHaveAttribute('aria-pressed', 'true');
      await preview.scrollIntoViewIfNeeded();
      await expect(preview).toBeInViewport();
      await page.screenshot({
        animations: 'disabled',
        path: path.join(output, `skill-editor-preview-${theme}-${width}.png`),
      });
      await previewToggle.press('Space');
      await expect(preview).toHaveCount(0);
      await expect(editor).toHaveValue('# Draft review guide\n\nCheck the revised links.');
    });
  } finally {
    await restore.evaluate((reset) => reset());
    await restore.dispose();
  }
}
