import { Solver, type Group, type Plan, type Table } from '../shared/solver';

/** Check every hard rule before the plan is published. */
export const handler = async (state: { groups: Group[]; plan: Plan; change: Group | null; tables: Table[]; forceInvalid?: boolean; result?: any }) => {
  if (state.forceInvalid) return { ...state, valid: false, checks: { everyoneSeated: false }, stats: null, checkedAt: new Date().toISOString() };
  const groups = state.change && !state.groups.some(g => g.id === state.change!.id) ? [...state.groups, state.change] : state.groups;
  const s = new Solver(state.tables, groups);
  const c = s.check(state.plan);
  return { ...state, groups, valid: c.valid, checks: c.checks, stats: c.stats, checkedAt: new Date().toISOString() };
};
