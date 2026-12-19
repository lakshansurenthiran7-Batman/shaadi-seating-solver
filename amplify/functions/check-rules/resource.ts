import { defineFunction } from '@aws-amplify/backend';

export const checkRules = defineFunction({
  name: 'checkRules',
  entry: './handler.ts',
  timeoutSeconds: 30,
  memoryMB: 512,
  runtime: 24,
});
