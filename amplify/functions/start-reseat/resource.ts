import { defineFunction } from '@aws-amplify/backend';

export const startReseat = defineFunction({
  name: 'startReseat',
  entry: './handler.ts',
  timeoutSeconds: 15,
  memoryMB: 512,
  runtime: 24,
});
