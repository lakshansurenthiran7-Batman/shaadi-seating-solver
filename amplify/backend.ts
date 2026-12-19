import { defineBackend } from '@aws-amplify/backend';
import { Duration, Stack, CfnOutput } from 'aws-cdk-lib';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as tasks from 'aws-cdk-lib/aws-stepfunctions-tasks';
import * as logs from 'aws-cdk-lib/aws-logs';
import { data } from './data/resource';
import { scoreHall } from './functions/score-hall/resource';
import { solvePlan } from './functions/solve-plan/resource';
import { repairPlan } from './functions/repair-plan/resource';
import { checkRules } from './functions/check-rules/resource';
import { startReseat } from './functions/start-reseat/resource';
import { getReseat } from './functions/get-reseat/resource';

const backend = defineBackend({ data, scoreHall, solvePlan, repairPlan, checkRules, startReseat, getReseat });

// The workflow lives in the same stack as the functions, so the API's
// start/status functions can point at it without a circular dependency.
const stack = Stack.of(backend.scoreHall.resources.lambda);

const invoke = (id: string, fn: { resources: { lambda: any } }) =>
  new tasks.LambdaInvoke(stack, id, {
    lambdaFunction: fn.resources.lambda,
    payloadResponseOnly: true,
    retryOnServiceExceptions: true,
  });

const score = invoke('ScoreHall', backend.scoreHall);
const repair = invoke('RepairPlan', backend.repairPlan);
const fullSolve = invoke('FullSolve', backend.solvePlan);
const check = invoke('CheckRules', backend.checkRules);
const published = new sfn.Succeed(stack, 'PublishPlan', { comment: 'Every hard rule holds: the new plan is published' });
const broken = new sfn.Fail(stack, 'RulesBroken', { error: 'RulesBroken', cause: 'A hard rule could not be met. The planner must add a table.' });

// No local fix for a late family? Fall back to a full solve.
repair.addCatch(fullSolve, { errors: ['NoRoom'], resultPath: '$.repairError' });

const rulesHold = new sfn.Choice(stack, 'RulesHold')
  .when(sfn.Condition.booleanEquals('$.valid', true), published)
  .otherwise(broken);

check.next(rulesHold);
repair.next(check);
fullSolve.next(check);

const smallChange = sfn.Condition.and(
  sfn.Condition.isPresent('$.change.id'),
  sfn.Condition.isPresent('$.plan.at'),
  sfn.Condition.numberLessThanEquals('$.change.size', 10),
);
const repairOrSolve = new sfn.Choice(stack, 'RepairOrSolve', { comment: 'Small change: repair. Anything else: full solve.' })
  .when(smallChange, repair)
  .otherwise(fullSolve);

const machine = new sfn.StateMachine(stack, 'ReseatWorkflow', {
  stateMachineName: `ShaadiReseat-${stack.node.addr.slice(0, 8)}`,
  definitionBody: sfn.DefinitionBody.fromChainable(score.next(repairOrSolve)),
  timeout: Duration.minutes(5),
  logs: {
    destination: new logs.LogGroup(stack, 'ReseatWorkflowLogs', { retention: logs.RetentionDays.ONE_WEEK }),
    level: sfn.LogLevel.ERROR,
  },
});

machine.grantStartExecution(backend.startReseat.resources.lambda);
machine.grantRead(backend.getReseat.resources.lambda);
backend.startReseat.addEnvironment('STATE_MACHINE_ARN', machine.stateMachineArn);

new CfnOutput(stack, 'ReseatStateMachineArn', { value: machine.stateMachineArn });
backend.addOutput({ custom: { reseatStateMachineArn: machine.stateMachineArn, region: stack.region } });
