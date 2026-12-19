import { defineFunction } from '@aws-amplify/backend';

/** Runs every morning: reminds couples and hall admins about weddings 7 days and 1 day away. */
export const reminders = defineFunction({
  name: 'weddingReminders',
  entry: './handler.ts',
  runtime: 24,
  timeoutSeconds: 60,
  resourceGroupName: 'data',
  schedule: 'every day',
  environment: { FROM_EMAIL: process.env.FROM_EMAIL ?? 'lakshansurenthiran7@gmail.com' },
});
