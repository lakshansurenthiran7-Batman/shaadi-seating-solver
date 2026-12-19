import { readGroups, sampleGroups, scoreHall } from '../shared/solver';

/** Step 1 of the re-seat workflow: validate the request and score every table for warmth, draught and access. */
export const handler = async (event: any) => {
  const groups = event?.useSample || !event?.groups ? sampleGroups() : readGroups(event.groups);
  const change = event?.change ? readGroups([event.change])[0] : null;
  if (change) change.late = true;
  const tables = scoreHall(Number(event?.tableCount) || 50);
  return {
    groups,
    plan: event?.plan ?? null,
    change,
    tables,
    requestedAt: new Date().toISOString(),
    hall: { tables: tables.length, warmTables: tables.filter(t => t.warm).length, aisleTables: tables.filter(t => t.acc).length },
  };
};
