import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { type GoalSummary, type PhaseGraph, summarizeGoal } from '@wrongstack/goal';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GoalView } from '../../src/components/GoalView.js';
import { useGoalCatalogStore } from '../../src/stores/goal-catalog-store';
import {
  useChatStore,
  useGoalAssessStore,
  useGoalRunStore,
  useWorktreeStore,
} from '../../src/stores/index.js';

const sendMock = vi.fn();
vi.mock('@/hooks/useWebSocket', () => ({
  useWebSocket: () => ({
    client: {
      send: sendMock,
    },
  }),
}));

vi.mock('@/components/activity-bar/nav', () => ({
  showPanel: vi.fn(),
}));

describe('GoalView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    useGoalCatalogStore.setState({ goals: [], selectedGoalId: null });
    useGoalRunStore.getState().clear();
    useGoalAssessStore.getState().clear();
    useChatStore.getState().clearMessages();
    useWorktreeStore.setState({ worktrees: [], baseBranch: 'main' });
  });

  afterEach(cleanup);

  it('mounts, fetches goal list and state, and renders goal start form', () => {
    const { container } = render(<GoalView onClose={() => {}} />);

    expect(sendMock).toHaveBeenCalledWith({ type: 'goal.list' });
    expect(sendMock).toHaveBeenCalledWith({ type: 'goal.status' });

    expect(container.querySelector('textarea')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Start Goal/i })).toBeTruthy();
  });

  it('submits goal and enters planning state with cancel option', async () => {
    const { container } = render(<GoalView onClose={() => {}} />);

    const textarea = container.querySelector('textarea')!;
    fireEvent.change(textarea, { target: { value: 'Build user auth system' } });

    const startBtn = screen.getByRole('button', { name: /Start Goal/i });
    fireEvent.click(startBtn);

    expect(sendMock).toHaveBeenCalledWith({
      type: 'goal.start',
      payload: expect.objectContaining({
        title: 'Build user auth system',
        autonomous: true,
        verifyTasks: true,
      }),
    });

    // In planning state, planning loader and cancel button appear
    expect(screen.getByText(/Planning phases…/i)).toBeTruthy();
    const cancelBtn = screen.getByRole('button', { name: /Cancel/i });
    fireEvent.click(cancelBtn);

    expect(sendMock).toHaveBeenCalledWith({
      type: 'goal.stop',
      payload: { goalId: expect.any(String) },
    });
  });

  it('offers the review of a finished Goal only when it has a branch', () => {
    const phase = { id: 'p1', name: 'Build', status: 'completed', tasks: [] };
    useGoalRunStore.setState({
      title: 'Done',
      status: 'completed',
      graphId: 'g1',
      phases: [phase],
    } as unknown as Parameters<typeof useGoalRunStore.setState>[0]);
    const goal = (branch: string | null): GoalSummary => ({
      ...summarizeGoal({
        id: 'g1',
        title: 'Done',
        phases: new Map(),
        failedPhaseIds: [],
        updatedAt: 1,
      } as unknown as PhaseGraph),
      status: 'completed',
      branch,
    });
    useGoalCatalogStore.setState({ goals: [goal(null)], selectedGoalId: 'g1' });
    render(<GoalView onClose={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Review changes' })).toBeNull();
    act(() => useGoalCatalogStore.setState({ goals: [goal('wstack/goal')] }));
    fireEvent.click(screen.getByRole('button', { name: 'Review changes' }));
    expect(sendMock).toHaveBeenLastCalledWith({ type: 'goal.review', payload: { goalId: 'g1' } });
  });

  it('renders interactive board view when phases exist', () => {
    useGoalRunStore.setState({
      title: 'Setup Database',
      status: 'running',
      overallPercent: 50,
      autonomous: true,
      goal: 'Setup PostgreSQL schema and migrations',
      phases: [
        {
          id: 'phase-1',
          name: 'Schema Design',
          status: 'completed',
          percent: 100,
          tasks: [
            {
              id: 'task-1',
              title: 'Create users table',
              status: 'completed',
              tags: [],
            },
          ],
        },
        {
          id: 'phase-2',
          name: 'Migrations',
          status: 'running',
          percent: 0,
          tasks: [
            {
              id: 'task-2',
              title: 'Add auth migration script',
              status: 'in_progress',
              tags: [],
            },
          ],
        },
      ] as any,
    });

    render(<GoalView onClose={() => {}} />);

    // Header items
    expect(screen.getByRole('heading', { name: 'Setup Database' })).toBeTruthy();
    expect(screen.getByText('Setup PostgreSQL schema and migrations')).toBeTruthy();

    // Controls: pause and stop. The old autonomous toggle was removed because
    // it only changed a persisted flag and did not alter the live scheduler.
    expect(screen.queryByRole('button', { name: /Autonomous/i })).toBeNull();
    const pauseBtn = screen.getByRole('button', { name: /Pause/i });
    fireEvent.click(pauseBtn);
    expect(sendMock).toHaveBeenCalledWith({
      type: 'goal.pause',
      payload: {},
    });

    // BoardView content: Phase columns
    expect(screen.getByText('Schema Design')).toBeTruthy();
    expect(screen.getByText('Migrations')).toBeTruthy();
    expect(screen.getByText('Create users table')).toBeTruthy();
    expect(screen.getByText('Add auth migration script')).toBeTruthy();

    // Layout switcher: switch to status swimlanes
    const statusLayoutBtn = screen.getByRole('button', { name: /Status/i });
    fireEvent.click(statusLayoutBtn);
    expect(screen.getByText('Pending')).toBeTruthy();
    expect(screen.getByText('In Progress')).toBeTruthy();
  });

  it('renders done controls (New and Revert) when run is finished', () => {
    useGoalRunStore.setState({
      title: 'Completed Run',
      status: 'completed',
      overallPercent: 100,
      phases: [
        {
          id: 'p1',
          name: 'Done Phase',
          status: 'completed',
          tasks: [],
        },
      ] as any,
    });

    render(<GoalView onClose={() => {}} />);

    // New button resets run
    const newBtn = screen.getByRole('button', { name: /New/i });
    fireEvent.click(newBtn);
    expect(sendMock).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'goal.clear' }));
    expect(useGoalRunStore.getState().phases).toEqual([]);
  });

  it('offers Resume for a stopped saved board', () => {
    useGoalRunStore.setState({
      graphId: 'saved-graph',
      title: 'Stopped Run',
      status: 'stopped',
      phases: [{ id: 'p1', name: 'Build', status: 'paused', tasks: [] }] as any,
    });
    render(<GoalView onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /Resume/i }));
    expect(sendMock).toHaveBeenCalledWith({
      type: 'goal.resume',
      payload: { graphId: 'saved-graph', goalId: 'saved-graph' },
    });
  });

  it('calls onClose when close button is clicked', () => {
    const onClose = vi.fn();
    render(<GoalView onClose={onClose} />);

    // Close button in header
    const closeBtns = screen.getAllByRole('button');
    const xBtn = closeBtns.find((b) => b.querySelector('svg.lucide-x'));
    expect(xBtn).toBeTruthy();
    fireEvent.click(xBtn!);
    expect(onClose).toHaveBeenCalled();
  });
});
