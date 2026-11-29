// Sharp corners square every radius; the chat working orb's disc, orbit ring and ripple
// are genuinely circular geometry and must keep their 50% radius. Runs in Chromium with
// the real stylesheets so a selector the browser drops (a pseudo-element inside a mixed
// :is() list) fails here instead of in the running app.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from '@playwright/test';

const read = (name) => readFile(new URL(`../src/${name}`, import.meta.url), 'utf8');
const [corners, status] = await Promise.all([
  read('square-corners.css'),
  read('session-status.css'),
]);

// The same DOM TurnTools.tsx renders for a running turn.
const working = `<div class="agent-working" role="status">
  <span class="agent-working-orb" aria-hidden="true"><svg width="13" height="13"></svg></span>
  <span class="agent-working-body">
    <span class="agent-working-head">
      <strong>WrongStack is working…</strong>
      <span class="agent-working-dots" aria-hidden="true"><i></i><i></i><i></i></span>
    </span>
  </span>
</div>`;

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.setContent(
    `<!doctype html><html lang="en" data-corners="sharp"><head><title>Sharp corners</title>
      <style>${corners}</style><style>${status}</style></head><body>${working}</body></html>`,
  );
  const radii = () =>
    page.evaluate(() => {
      const read = (element, pseudo) => {
        const style = getComputedStyle(element, pseudo);
        return {
          content: style.content,
          corners: ['TopLeft', 'TopRight', 'BottomLeft', 'BottomRight'].map(
            (corner) => style[`border${corner}Radius`],
          ),
        };
      };
      const orb = document.querySelector('.agent-working-orb');
      return {
        card: read(document.querySelector('.agent-working')),
        dot: read(document.querySelector('.agent-working-dots i')),
        orb: read(orb),
        ring: read(orb, '::before'),
        ripple: read(orb, '::after'),
      };
    });

  const sharp = await radii();
  const square = (part) => assert.deepEqual(part.corners, ['0px', '0px', '0px', '0px']);
  const circular = (part, name) => {
    assert.notEqual(part.content, 'none', `${name} is rendered`);
    assert.ok(
      part.corners.every((value) => value !== '0px') && new Set(part.corners).size === 1,
      `${name} keeps one non-zero radius on every corner under sharp: ${part.corners}`,
    );
  };
  square(sharp.card);
  square(sharp.dot);
  circular(sharp.orb, 'the working orb');
  circular(sharp.ring, 'the orbit ring');
  circular(sharp.ripple, 'the ripple');

  // Control: without the sharp appearance the same geometry is round, so the check is not
  // passing on an unloaded stylesheet.
  await page.evaluate(() => document.documentElement.removeAttribute('data-corners'));
  const soft = await radii();
  for (const [name, part] of [
    ['orb', soft.orb],
    ['ring', soft.ring],
    ['ripple', soft.ripple],
  ]) {
    assert.deepEqual(part.corners, ['50%', '50%', '50%', '50%'], `${name} is a circle by default`);
  }
  console.log('PASS: sharp corners keep the working orb, orbit ring and ripple circular');
} finally {
  await browser.close();
}
