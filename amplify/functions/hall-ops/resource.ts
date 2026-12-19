import { defineFunction } from '@aws-amplify/backend';

/** One Lambda behind every sensitive operation: bookings, approvals, payments, admins, dashboard numbers. */
export const hallOps = defineFunction({
  name: 'hallOps',
  entry: './handler.ts',
  runtime: 24,
  timeoutSeconds: 30,
  memoryMB: 512,
  resourceGroupName: 'data',
  environment: {
    FROM_EMAIL: process.env.FROM_EMAIL ?? 'lakshansurenthiran7@gmail.com',
    RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID ?? '',
    RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET ?? '',
    WHATSAPP_TOKEN: process.env.WHATSAPP_TOKEN ?? '',
    WHATSAPP_PHONE_ID: process.env.WHATSAPP_PHONE_ID ?? '',
  },
});
