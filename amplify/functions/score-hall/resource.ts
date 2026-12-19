import { defineFunction } from '@aws-amplify/backend';

export const scoreHall = defineFunction({
  name: 'scoreHall',
  entry: './handler.ts',
  timeoutSeconds: 30,
  memoryMB: 512,
  runtime: 24,
});
