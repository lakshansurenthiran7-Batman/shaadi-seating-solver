import { Solver, type Group, type Plan, type Table } from '../shared/solver';

/** Small change: seat the late family and move as few seated guests as possible. Throws NoRoom so the workflow can fall back to a full solve. */
export const handler = async (state: { groups: Group[]; plan: Plan; change: Group; tables: Table[] }) => {
  const s = new Solver(state.tables, state.groups);
  const r = s.repair(state.plan, state.change);
  const movedGuests = r.moved.reduce((n, id) => n + (s.byId.get(id)?.size ?? 0), 0);
  return { ...state, plan: r.plan, result: { mode: r.mode, table: r.table, moved: r.moved, movedNames: r.moved.map(id => s.byId.get(id)?.name), dest: r.dest, movedGuests } };
};
