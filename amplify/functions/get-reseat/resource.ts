import { defineFunction } from '@aws-amplify/backend';

export const getReseat = defineFunction({
  name: 'getReseat',
  entry: './handler.ts',
  timeoutSeconds: 15,
  memoryMB: 512,
  runtime: 24,
});
