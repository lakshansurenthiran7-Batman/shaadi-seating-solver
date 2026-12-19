// npm run local
// Runs SHAADI's AWS backend on this computer with AWS's own tools, no AWS account needed:
//   - AWS SAM CLI runs the real Lambda functions (sam local start-lambda, in Docker)
//   - AWS Step Functions Local runs the real re-seat workflow (Docker image amazon/aws-stepfunctions-local)
//   - this script serves the website at http://localhost:4000 and connects its "Live on AWS" section to them.
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createConnection } from 'node:net';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const require = createRequire(import.meta.url);
const WIN = process.platform === 'win32';
const PORT = Number(process.env.PORT || 4000);
const LAMBDA_PORT = 3001, SFN_PORT = 8083;
const SFN_ENDPOINT = process.env.SFN_ENDPOINT || `http://localhost:${SFN_PORT}`;
const SKIP_INFRA = process.env.SKIP_INFRA === '1'; // tests only: use an already running Step Functions endpoint
const ACCOUNT = '123456789012', REGION = 'us-east-1';
const children = [];

// Razorpay Test Mode keys from a .env file next to package.json (never commit it):
//   RAZORPAY_KEY_ID=rzp_test_xxxxxxxx
//   RAZORPAY_KEY_SECRET=xxxxxxxxxxxx
const envFile = join(root, '.env');
if (existsSync(envFile)) for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
}
const RZP_ID = process.env.RAZORPAY_KEY_ID ?? '', RZP_SECRET = process.env.RAZORPAY_KEY_SECRET ?? '';
const PAYMENTS = join(here, 'payments.json');
const paymentsLog = () => { try { return JSON.parse(readFileSync(PAYMENTS, 'utf8')); } catch { return []; } };
const rzp = async (path, init = {}) => {
  const r = await fetch((process.env.RAZORPAY_API_BASE || 'https://api.razorpay.com/v1') + path, { ...init, headers: { authorization: 'Basic ' + Buffer.from(`${RZP_ID}:${RZP_SECRET}`).toString('base64'), 'content-type': 'application/json', ...(init.headers ?? {}) } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error?.description ?? `Razorpay answered ${r.status}`);
  return j;
};
const pending = new Map(); // orderId → what was ordered, so the amount can't be changed in the browser

const say = (m) => console.log(`\x1b[33m▸\x1b[0m ${m}`);
const fail = (m) => { console.error(`\x1b[31m✖ ${m}\x1b[0m`); cleanup(); process.exit(1); };
const has = (cmd, args = ['--version']) => spawnSync(cmd, args, { shell: WIN, stdio: 'ignore' }).status === 0;
const run = (cmd, args, opts = {}) => spawnSync(cmd, args, { cwd: root, shell: WIN, stdio: 'inherit', ...opts });
function waitPort(port, ms) {
  const end = Date.now() + ms;
  return new Promise((res, rej) => {
    const tryOnce = () => {
      const s = createConnection({ port, host: '127.0.0.1' }, () => { s.end(); res(); });
      s.on('error', () => (Date.now() > end ? rej(new Error(`nothing answered on port ${port}`)) : setTimeout(tryOnce, 700)));
    };
    tryOnce();
  });
}
function cleanup() {
  for (const c of children) {
    try { WIN ? spawnSync('taskkill', ['/pid', String(c.pid), '/T', '/F'], { stdio: 'ignore' }) : process.kill(-c.pid, 'SIGTERM'); } catch { /* already gone */ }
  }
  if (!SKIP_INFRA) spawnSync('docker', ['rm', '-f', 'shaadi-sfn-local'], { stdio: 'ignore', shell: WIN });
}
process.on('SIGINT', () => { say('Stopping…'); cleanup(); process.exit(0); });
process.on('SIGTERM', () => { cleanup(); process.exit(0); });

// 1. Tools
if (!SKIP_INFRA) {
  if (!has('docker', ['info'])) fail('Docker is not running. Install Docker Desktop (https://www.docker.com/products/docker-desktop/), start it, and run npm run local again.');
  if (!has('sam')) fail('AWS SAM CLI is not installed. Install it from https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html and run npm run local again.');
}

// 2. Build the Lambda functions and the website
say('Building the Lambda functions from amplify/functions …');
if (run(process.execPath, [join(here, 'build.mjs')]).status !== 0) fail('Building the Lambda functions failed.');
if (!existsSync(join(root, 'public/app/entry.js'))) run(process.execPath, [join(root, 'scripts/build-app.mjs')]);

// 3. Lambda (SAM CLI) and Step Functions Local (Docker)
if (!SKIP_INFRA) {
  say(`Starting the Lambda functions with SAM CLI on port ${LAMBDA_PORT} (the first run downloads the Node.js Lambda image) …`);
  const sam = spawn('sam', ['local', 'start-lambda', '-t', join(here, 'template.yaml'), '--port', String(LAMBDA_PORT), '--host', '0.0.0.0', '--warm-containers', 'EAGER'],
    { cwd: here, shell: WIN, stdio: ['ignore', 'inherit', 'inherit'], detached: !WIN });
  children.push(sam);
  sam.on('exit', (code) => { if (code) fail(`SAM CLI stopped (exit ${code}).`); });

  say(`Starting AWS Step Functions Local on port ${SFN_PORT} …`);
  spawnSync('docker', ['rm', '-f', 'shaadi-sfn-local'], { stdio: 'ignore', shell: WIN });
  // --platform: the image is built for Intel/AMD; Docker Desktop runs it on Apple Silicon Macs too.
  const d = run('docker', ['run', '-d', '--platform', 'linux/amd64', '--name', 'shaadi-sfn-local', '-p', `${SFN_PORT}:8083`, '--add-host=host.docker.internal:host-gateway',
    '-e', `LAMBDA_ENDPOINT=http://host.docker.internal:${LAMBDA_PORT}`, '-e', `AWS_DEFAULT_REGION=${REGION}`, '-e', `AWS_ACCOUNT_ID=${ACCOUNT}`,
    'amazon/aws-stepfunctions-local']);
  if (d.status !== 0) fail('Could not start Step Functions Local in Docker.');
  try { await waitPort(SFN_PORT, 120000); await waitPort(LAMBDA_PORT, 300000); } catch (e) { fail(String(e.message)); }
}

// 4. Create the workflow from the same definition Amplify deploys
process.env.AWS_REGION = REGION;
process.env.AWS_ACCESS_KEY_ID ||= 'local';
process.env.AWS_SECRET_ACCESS_KEY ||= 'local';
process.env.AWS_ENDPOINT_URL_SFN = SFN_ENDPOINT;
const { SFNClient, CreateStateMachineCommand, ListStateMachinesCommand } = require('@aws-sdk/client-sfn');
const sfn = new SFNClient({ region: REGION, endpoint: SFN_ENDPOINT });
let asl = readFileSync(join(here, 'reseat-workflow.asl.json'), 'utf8');
for (const [k, fn] of Object.entries({ ScoreHallArn: 'ScoreHall', SolvePlanArn: 'SolvePlan', RepairPlanArn: 'RepairPlan', CheckRulesArn: 'CheckRules' }))
  asl = asl.replaceAll('${' + k + '}', `arn:aws:lambda:${REGION}:${ACCOUNT}:function:${fn}`);
let machineArn;
for (let i = 0; i < 20 && !machineArn; i++) {
  try {
    const list = await sfn.send(new ListStateMachinesCommand({}));
    machineArn = list.stateMachines?.find((m) => m.name === 'ShaadiReseat')?.stateMachineArn;
    if (!machineArn) machineArn = (await sfn.send(new CreateStateMachineCommand({ name: 'ShaadiReseat', definition: asl, roleArn: `arn:aws:iam::${ACCOUNT}:role/ShaadiReseatRole` }))).stateMachineArn;
  } catch (e) { if (i === 19) fail('Step Functions Local did not accept the workflow: ' + e.message); await new Promise((r) => setTimeout(r, 1500)); }
}
process.env.STATE_MACHINE_ARN = machineArn;
say(`Workflow ready: ${machineArn}`);

// 5. The website, plus the same two calls the Amplify API makes (startReseat / getReseat Lambda handlers)
const startReseat = require(join(here, 'build/start-reseat/index.js')).handler;
const getReseat = require(join(here, 'build/get-reseat/index.js')).handler;
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
const readBody = (req) => new Promise((res, rej) => { let b = ''; req.on('data', (c) => { b += c; if (b.length > 2e6) req.destroy(); }); req.on('end', () => res(b)); req.on('error', rej); });

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/local/health') return send(res, 200, { ok: true, engine: SKIP_INFRA ? 'a test workflow endpoint' : 'the AWS workflow and solver', stateMachineArn: machineArn });
    if (url.pathname === '/local/reseat' && req.method === 'POST') return send(res, 200, await startReseat({ arguments: { payload: await readBody(req) } }));
    if (url.pathname === '/local/status') return send(res, 200, await getReseat({ arguments: { executionArn: url.searchParams.get('arn') ?? '' } }));
    if (url.pathname === '/amplify_outputs.json') return send(res, 404, { error: 'not on AWS' });

    // ---- Razorpay Test Mode: the server creates the order and verifies the payment; the browser is never trusted ----
    if (url.pathname === '/local/pay/config') return send(res, 200, { ready: !!(RZP_ID && RZP_SECRET), testMode: RZP_ID.startsWith('rzp_test_'), keyId: RZP_ID });
    if (url.pathname === '/local/pay/history') return send(res, 200, paymentsLog().slice(-20).reverse());
    if (url.pathname === '/local/pay/order' && req.method === 'POST') {
      if (!RZP_ID || !RZP_SECRET) return send(res, 400, { error: 'Add your Razorpay Test Mode keys to .env first (see local/README.md).' });
      if (!RZP_ID.startsWith('rzp_test_')) return send(res, 400, { error: 'Only Test Mode keys (rzp_test_…) are allowed in this demo.' });
      const b = JSON.parse((await readBody(req)) || '{}');
      const total = Math.round(Number(b.total)), pct = Math.min(100, Math.max(1, Math.round(Number(b.advancePercent) || 25)));
      if (!Number.isFinite(total) || total < 1 || total > 5_000_000) return send(res, 400, { error: 'Enter a total between ₹1 and ₹50,00,000.' });
      const amount = Math.max(1, Math.round((total * pct) / 100));
      const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
      const booking = { couple: clean(b.couple, 80) || 'Wedding', hall: clean(b.hall, 80) || 'SHAADI hall', date: clean(b.date, 10), total, advancePercent: pct, amount };
      const order = await rzp('/orders', { method: 'POST', body: JSON.stringify({ amount: amount * 100, currency: 'INR', receipt: 'shaadi-' + Date.now(), notes: { couple: booking.couple, hall: booking.hall, date: booking.date } }) });
      pending.set(order.id, booking);
      return send(res, 200, { keyId: RZP_ID, orderId: order.id, amount: order.amount, currency: order.currency, booking });
    }
    if (url.pathname === '/local/pay/verify' && req.method === 'POST') {
      const b = JSON.parse((await readBody(req)) || '{}');
      const orderId = String(b.orderId ?? ''), paymentId = String(b.paymentId ?? ''), signature = String(b.signature ?? '');
      const booking = pending.get(orderId);
      if (!booking) return send(res, 400, { error: 'Unknown order. Start the payment again.' });
      const want = createHmac('sha256', RZP_SECRET).update(`${orderId}|${paymentId}`).digest('hex');
      const sigOk = want.length === signature.length && timingSafeEqual(Buffer.from(want), Buffer.from(signature));
      if (!sigOk) return send(res, 400, { error: 'Signature did not match. The payment was not recorded.' });
      const pay = await rzp('/payments/' + encodeURIComponent(paymentId));
      const statusOk = ['captured', 'authorized'].includes(pay.status), orderOk = pay.order_id === orderId, amountOk = pay.amount === booking.amount * 100;
      if (!statusOk || !orderOk || !amountOk) return send(res, 400, { error: `Razorpay has not confirmed this payment (status: ${pay.status}).` });
      const receipt = { number: 'SHD-' + paymentId.slice(-8).toUpperCase(), at: new Date().toISOString(), ...booking, paymentId, orderId, method: pay.method, status: pay.status, email: pay.email, contact: pay.contact, checks: { signature: true, razorpayStatus: pay.status, amountMatches: true } };
      pending.delete(orderId);
      writeFileSync(PAYMENTS, JSON.stringify([...paymentsLog(), receipt], null, 2));
      return send(res, 200, receipt);
    }
    let file = normalize(join(root, 'public', decodeURIComponent(url.pathname)));
    if (!file.startsWith(join(root, 'public'))) return send(res, 403, { error: 'forbidden' });
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) return send(res, 404, 'Not found', 'text/plain');
    return send(res, 200, readFileSync(file), TYPES[extname(file)] ?? 'application/octet-stream');
  } catch (e) {
    return send(res, 500, { error: e?.message ?? String(e) });
  }
}).listen(PORT, () => {
  console.log(`\n\x1b[32m✔ SHAADI is running on your computer with AWS Lambda (SAM CLI) and AWS Step Functions Local.\x1b[0m`);
  console.log(`  Website:          http://localhost:${PORT}/`);
  console.log(`  Live AWS demo:    http://localhost:${PORT}/#live`);
  console.log(`  Test payment:     http://localhost:${PORT}/pay.html   ${RZP_ID ? (RZP_ID.startsWith('rzp_test_') ? '(Razorpay Test Mode keys found)' : '(only rzp_test_ keys are allowed)') : '(add Razorpay Test Mode keys to .env)'}`);
  console.log(`  Terminal demo:    npm run local:demo   (in a second terminal)`);
  console.log('  Press Ctrl+C to stop.\n');
});
