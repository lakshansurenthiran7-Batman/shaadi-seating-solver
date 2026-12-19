import { defineFunction } from '@aws-amplify/backend';

/** Razorpay webhook (Lambda function URL): confirms captured payments on the server. */
export const razorpayWebhook = defineFunction({
  name: 'razorpayWebhook',
  entry: './handler.ts',
  runtime: 24,
  timeoutSeconds: 20,
  resourceGroupName: 'data',
  environment: {
    FROM_EMAIL: process.env.FROM_EMAIL ?? 'lakshansurenthiran7@gmail.com',
    RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET ?? '',
  },
});
