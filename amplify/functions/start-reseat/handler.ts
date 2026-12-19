import { SFNClient, StartExecutionCommand } from '@aws-sdk/client-sfn';

const sfn = new SFNClient({});

/** AppSync mutation `reseat`: starts one run of the re-seat workflow in Step Functions. */
export const handler = async (event: any) => {
  const raw = event?.arguments?.payload;
  const payload = typeof raw === 'string' ? JSON.parse(raw) : (raw ?? {});
  const input = JSON.stringify(payload);
  if (input.length > 200_000) throw new Error('Request is too large');
  const out = await sfn.send(new StartExecutionCommand({
    stateMachineArn: process.env.STATE_MACHINE_ARN,
    name: `reseat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    input,
  }));
  return { executionArn: out.executionArn, startDate: out.startDate?.toISOString() };
};
