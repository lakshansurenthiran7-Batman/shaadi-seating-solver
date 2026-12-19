import { defineFunction } from '@aws-amplify/backend';

export const repairPlan = defineFunction({
  name: 'repairPlan',
  entry: './handler.ts',
  timeoutSeconds: 60,
  memoryMB: 512,
  runtime: 24,
});
