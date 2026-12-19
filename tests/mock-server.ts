// Local stand-in for AppSync + Step Functions, using the real Lambda handlers.
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { handler as score } from '../amplify/functions/score-hall/handler';
import { handler as repair } from '../amplify/functions/repair-plan/handler';
import { handler as solve } from '../amplify/functions/solve-plan/handler';
import { handler as check } from '../amplify/functions/check-rules/handler';
const runs = new Map<string, any>();
async function execute(arn: string, input: any) {
  const r = runs.get(arn); const step = (n: string) => r.steps.push(n);
  try {
    step('ScoreHall'); let s: any = await score(input); step('RepairOrSolve');
    if (s.change?.id != null && s.plan?.at && s.change.size <= 10) { step('RepairPlan'); try { s = await repair(s); } catch (e: any) { if (e.name !== 'NoRoom') throw e; step('FullSolve'); s = await solve({ ...s, repairError: {} }); } }
    else { step('FullSolve'); s = await solve(s); }
    step('CheckRules'); s = await check(s); step('RulesHold');
    if (s.valid) { step('PublishPlan'); r.status = 'SUCCEEDED'; r.output = { plan: s.plan, result: s.result, valid: s.valid, checks: s.checks, stats: s.stats, change: s.change }; }
    else { step('RulesBroken'); r.status = 'FAILED'; r.error = 'RulesBroken'; r.cause = 'A hard rule could not be met. The planner must add a table.'; }
  } catch (e: any) { r.status = 'FAILED'; r.error = e.name; r.cause = e.message; }
}
http.createServer(async (req, res) => {
  if (req.method === 'POST' && req.url === '/graphql') {
    let b = ''; for await (const c of req) b += c; const { query, variables } = JSON.parse(b);
    res.setHeader('content-type', 'application/json');
    if (query.includes('reseat(')) { const arn = `arn:aws:states:local:0:execution:ShaadiReseat:run-${Date.now()}`; runs.set(arn, { status: 'RUNNING', steps: [] }); setTimeout(() => execute(arn, JSON.parse(variables.p)), 300); return res.end(JSON.stringify({ data: { reseat: JSON.stringify({ executionArn: arn }) } })); }
    const r = runs.get(variables.a); return res.end(JSON.stringify({ data: { reseatStatus: JSON.stringify({ status: r.status, steps: r.steps, output: r.output ?? null, error: r.error ?? null, cause: r.cause ?? null }) } }));
  }
  const f = 'dist' + (req.url === '/' ? '/index.html' : req.url!.split('?')[0]);
  if (existsSync(f)) { res.setHeader('content-type', f.endsWith('.js') ? 'text/javascript' : f.endsWith('.json') ? 'application/json' : 'text/html'); return res.end(readFileSync(f)); }
  res.statusCode = 404; res.end();
}).listen(8787, () => console.log('mock on 8787'));
