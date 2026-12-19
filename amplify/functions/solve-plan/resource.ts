import { defineFunction } from '@aws-amplify/backend';

export const solvePlan = defineFunction({
  name: 'solvePlan',
  entry: './handler.ts',
  timeoutSeconds: 60,
  memoryMB: 512,
  runtime: 24,
});
