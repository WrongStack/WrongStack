import { render } from 'ink-testing-library';
import { describe, expect, it } from 'vitest';
import { type AcpPickerState, INITIAL_ACP_PICKER_STATE } from '../src/acp-settings-picker-model.js';
import { AcpSettingsPicker } from '../src/components/acp-settings-picker.js';

const options: AcpPickerState['options'] = [
  {
    id: 'model',
    name: 'Model',
    category: 'model',
    currentValue: 'gpt-6.2-sol',
    options: [
      { value: 'gpt-6.2-sol', name: 'GPT-6.2 Sol' },
      { value: 'gpt-5.4', name: 'GPT-5.4' },
    ],
  },
];

const modes: AcpPickerState['modes'] = [
  {
    id: 'mode',
    name: 'Session mode',
    category: 'mode',
    currentValue: 'agent-full-access',
    options: [
      { value: 'agent', name: 'Agent' },
      { value: 'agent-full-access', name: 'Full Access' },
    ],
    selectableValues: ['agent', 'agent-full-access'],
  },
];

function state(over: Partial<AcpPickerState>): AcpPickerState {
  return { ...INITIAL_ACP_PICKER_STATE, open: true, agentId: 'codex-cli', ...over };
}

describe('AcpSettingsPicker render', () => {
  it('lists model and mode rows with the current values and a hint', () => {
    const { lastFrame } = render(
      <AcpSettingsPicker picker={state({ options, modes, hint: 'Saved.' })} columns={100} />,
    );
    const frame = lastFrame() ?? '';
    expect(frame).toContain('ACP');
    expect(frame).toContain('Model: GPT-6.2 Sol (2)');
    expect(frame).toContain('[mode] Session mode: Full Access');
    expect(frame).toContain('Saved.');
  });

  it('shows loading, saving and empty states', () => {
    expect(render(<AcpSettingsPicker picker={state({ loading: true })} />).lastFrame()).toContain(
      'Reading agent settings',
    );
    expect(
      render(<AcpSettingsPicker picker={state({ saving: true, options })} />).lastFrame(),
    ).toContain('Applying…');
    expect(render(<AcpSettingsPicker picker={state({})} />).lastFrame()).toContain(
      'does not advertise',
    );
  });

  it('renders the choices view with search filtering and no-match text', () => {
    const choices = render(
      <AcpSettingsPicker
        picker={state({ options, view: 'choices', searchQuery: '5.4', hint: 'pick one' })}
        columns={100}
      />,
    ).lastFrame();
    expect(choices).toContain('Search: 5.4');
    expect(choices).toContain('GPT-5.4');
    expect(choices).not.toContain('GPT-6.2 Sol ✓');
    expect(choices).toContain('pick one');

    const none = render(
      <AcpSettingsPicker
        picker={state({ options, view: 'choices', searchQuery: 'zzz', saving: true })}
      />,
    ).lastFrame();
    expect(none).toContain('No matching choices.');
    expect(none).toContain('Applying selection');
  });

  it('tags the dangerous mode in the choices view', () => {
    const frame = render(
      <AcpSettingsPicker picker={state({ modes, view: 'choices' })} columns={100} />,
    ).lastFrame();
    expect(frame).toContain('Full Access');
  });
});
