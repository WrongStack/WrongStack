import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { HealthDashboard } from '../../src/components/TechStackView/HealthDashboard';

const point = {
  snapshotId: 's',
  createdAt: '2026-01-01',
  dependencies: 3,
  vulnerable: 0,
  outdated: 0,
};
afterEach(cleanup);
it('distinguishes unobserved, incomplete and checked snapshots', () => {
  const { rerender } = render(<HealthDashboard points={[]} />);
  expect(screen.queryByRole('region')).toBeNull();
  rerender(<HealthDashboard points={[point]} />);
  expect(screen.queryByRole('progressbar')).toBeNull();
  rerender(
    <HealthDashboard points={[{ ...point, coverage: 'partial', checked: 1, outstanding: 1 }]} />,
  );
  expect(screen.getByRole('progressbar').getAttribute('value')).toBe('1');
  expect(screen.getByText('2')).toBeTruthy();
  rerender(
    <HealthDashboard
      points={[{ ...point, coverage: 'full', checked: 3, licensed: 2, registryChecked: 1 }]}
    />,
  );
  expect(screen.getAllByRole('progressbar')).toHaveLength(3);
});
