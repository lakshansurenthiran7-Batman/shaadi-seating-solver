import { DescribeExecutionCommand, GetExecutionHistoryCommand, SFNClient } from '@aws-sdk/client-sfn';

const sfn = new SFNClient({});

/** AppSync query `reseatStatus`: the run's status, the workflow steps entered so far, and the result once it finishes. */
export const handler = async (event: any) => {
  const executionArn = String(event?.arguments?.executionArn ?? '');
  if (!executionArn.startsWith('arn:aws:states:')) throw new Error('Unknown run');
  const d = await sfn.send(new DescribeExecutionCommand({ executionArn }));
  const h = await sfn.send(new GetExecutionHistoryCommand({ executionArn, maxResults: 200 }));
  const steps = (h.events ?? []).filter(e => e.stateEnteredEventDetails?.name).map(e => e.stateEnteredEventDetails!.name);
  let output: any = null;
  if (d.output) {
    const o = JSON.parse(d.output);
    output = { plan: o.plan, result: o.result, valid: o.valid, checks: o.checks, stats: o.stats, change: o.change };
  }
  return { status: d.status, steps, output, error: d.error ?? null, cause: d.cause ?? null, startDate: d.startDate?.toISOString(), stopDate: d.stopDate?.toISOString() };
};
