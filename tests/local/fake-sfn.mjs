// TEST ONLY: a small stand-in for AWS Step Functions Local, for machines without Docker.
// It speaks the Step Functions JSON API and runs the workflow definition (local/reseat-workflow.asl.json)
// with the bundled Lambda handlers in-process. npm run local uses the real Step Functions Local instead.
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const FN = { ScoreHall: 'score-hall', SolvePlan: 'solve-plan', RepairPlan: 'repair-plan', CheckRules: 'check-rules' };
const handlers = Object.fromEntries(Object.entries(FN).map(([k, d]) => [k, require(`../../local/build/${d}/index.js`).handler]));
const machines = new Map(), runs = new Map();
const get = (o, path) => path.replace(/^\$\.?/, '').split('.').filter(Boolean).reduce((a, k) => (a == null ? undefined : a[k]), o);
const set = (o, path, v) => { const ks = path.replace(/^\$\.?/, '').split('.'); const c = structuredClone(o); let t = c; ks.slice(0, -1).forEach((k) => (t = t[k] ??= {})); t[ks.at(-1)] = v; return c; };
const test = (r, input) => {
  if (r.And) return r.And.every((x) => test(x, input));
  const v = get(input, r.Variable);
  if ('IsPresent' in r) return (v !== undefined) === r.IsPresent;
  if ('NumericLessThanEquals' in r) return typeof v === 'number' && v <= r.NumericLessThanEquals;
  if ('BooleanEquals' in r) return v === r.BooleanEquals;
  throw new Error('Unsupported choice rule');
};
async function execute(def, input, run) {
  let name = def.StartAt, data = input;
  for (;;) {
    const s = def.States[name];
    run.events.push({ timestamp: Date.now() / 1000, type: s.Type + 'StateEntered', id: run.events.length + 1, stateEnteredEventDetails: { name } });
    if (s.Type === 'Succeed') { run.status = 'SUCCEEDED'; run.output = JSON.stringify(data); break; }
    if (s.Type === 'Fail') { run.status = 'FAILED'; run.error = s.Error; run.cause = s.Cause; break; }
    if (s.Type === 'Choice') { name = (s.Choices.find((c) => test(c, data)) ?? { Next: s.Default }).Next; continue; }
    if (s.Type === 'Task') {
      const fn = s.Resource.split(':').pop();
      try { data = JSON.parse(JSON.stringify(await handlers[fn](data))); name = s.Next; }
      catch (e) {
        const c = (s.Catch ?? []).find((x) => x.ErrorEquals.includes(e.name) || x.ErrorEquals.includes('States.ALL'));
        if (!c) { run.status = 'FAILED'; run.error = e.name; run.cause = e.message; break; }
        data = c.ResultPath ? set(data, c.ResultPath, { Error: e.name, Cause: e.message }) : data; name = c.Next;
      }
      await new Promise((r) => setTimeout(r, 150));
      continue;
    }
    throw new Error('Unsupported state ' + s.Type);
  }
  run.stopDate = Date.now() / 1000;
}
createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const op = String(req.headers['x-amz-target'] ?? '').split('.').pop(), p = JSON.parse(b || '{}');
    const ok = (o) => { res.writeHead(200, { 'content-type': 'application/x-amz-json-1.0' }); res.end(JSON.stringify(o)); };
    if (op === 'ListStateMachines') return ok({ stateMachines: [...machines.values()].map((m) => ({ name: m.name, stateMachineArn: m.arn, type: 'STANDARD', creationDate: 0 })) });
    if (op === 'CreateStateMachine') { const arn = `arn:aws:states:us-east-1:123456789012:stateMachine:${p.name}`; machines.set(arn, { name: p.name, arn, def: JSON.parse(p.definition) }); return ok({ stateMachineArn: arn, creationDate: Date.now() / 1000 }); }
    if (op === 'StartExecution') {
      const m = machines.get(p.stateMachineArn), arn = `arn:aws:states:us-east-1:123456789012:execution:${m.name}:${p.name}`;
      const run = { status: 'RUNNING', events: [], startDate: Date.now() / 1000 }; runs.set(arn, run);
      execute(m.def, JSON.parse(p.input), run).catch((e) => { run.status = 'FAILED'; run.error = 'States.Runtime'; run.cause = e.message; });
      return ok({ executionArn: arn, startDate: run.startDate });
    }
    const run = runs.get(p.executionArn);
    if (op === 'DescribeExecution') return ok({ executionArn: p.executionArn, status: run.status, output: run.output, error: run.error, cause: run.cause, startDate: run.startDate, stopDate: run.stopDate });
    if (op === 'GetExecutionHistory') return ok({ events: run.events });
    res.writeHead(400); res.end(JSON.stringify({ __type: 'UnknownOperation' }));
  });
}).listen(Number(process.env.FAKE_SFN_PORT || 8099), () => console.log('test Step Functions endpoint on', process.env.FAKE_SFN_PORT || 8099));
