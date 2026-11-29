// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { SettingsSectionSelect } from '../src/SettingsSectionSelect';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
// Radix Select scrolls its options into view and captures the pointer; jsdom has neither.
Element.prototype.scrollIntoView ??= () => {};
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => {};

const sections = [
  { id: 'providers', title: 'Providers & models', group: 'Models' },
  { id: 'cost-tiers', title: 'Cost tiers', group: 'Models' },
  { id: 'execution', title: 'Execution & permissions', group: 'Conversations' },
];

function mount(list: typeof sections, section: string) {
  const onSelect = vi.fn();
  const host = document.body.appendChild(document.createElement('div'));
  act(() =>
    createRoot(host).render(
      createElement(SettingsSectionSelect, { sections: list, section, onSelect }),
    ),
  );
  const trigger = host.querySelector<HTMLElement>('[role="combobox"]')!;
  const open = () => {
    act(() => {
      trigger.focus();
      trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    return document.querySelector<HTMLElement>('[role="listbox"]')!;
  };
  return { trigger, open, onSelect };
}

describe('narrow settings section picker', () => {
  it('groups the sections like the list, shows the open one and opens another', () => {
    const { trigger, open, onSelect } = mount(sections, 'cost-tiers');
    expect(trigger.getAttribute('aria-label')).toBe('Settings section');
    expect(trigger.textContent).toBe('Cost tiers');
    const list = open();
    const groups = [...list.querySelectorAll('[role="group"]')].map((group) => [
      group.firstElementChild?.textContent,
      [...group.querySelectorAll('[role="option"]')].map((option) => option.textContent),
    ]);
    expect(groups).toEqual([
      ['Models', ['Providers & models', 'Cost tiers']],
      ['Conversations', ['Execution & permissions']],
    ]);
    const execution = list.querySelector<HTMLElement>('[data-section="execution"]')!;
    act(() => {
      execution.focus();
      execution.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    expect(onSelect).toHaveBeenCalledWith('execution');
  });

  it('asks for a choice when a search hides the open section', () => {
    const { trigger } = mount(sections.slice(2), 'cost-tiers');
    expect(trigger.textContent).toBe('Choose a section');
    expect(trigger.hasAttribute('data-placeholder')).toBe(true);
  });
});
