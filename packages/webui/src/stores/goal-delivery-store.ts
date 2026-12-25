import type {
  GoalMergedReply,
  GoalReviewedReply,
} from '@wrongstack/project-surfaces/goals/GoalDelivery';
import { create } from 'zustand';

/** The latest replies about merging a finished Goal; the Goal view reads them. */
export const useGoalDeliveryStore = create<{
  reviewed?: GoalReviewedReply | undefined;
  merged?: GoalMergedReply | undefined;
}>()(() => ({}));
