import { defineFunction } from '@aws-amplify/backend';

export const postConfirmation = defineFunction({
  name: 'postConfirmation',
  entry: './handler.ts',
  runtime: 24,
  resourceGroupName: 'auth',
  environment: { SUPER_ADMIN_EMAIL: process.env.SUPER_ADMIN_EMAIL ?? 'lakshansurenthiran7@gmail.com' },
});
