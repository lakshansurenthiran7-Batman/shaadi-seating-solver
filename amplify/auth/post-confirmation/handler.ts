import type { PostConfirmationTriggerHandler } from 'aws-lambda';
import { AdminAddUserToGroupCommand, CognitoIdentityProviderClient } from '@aws-sdk/client-cognito-identity-provider';

const cognito = new CognitoIdentityProviderClient({});

/** Every new account becomes a Customer. The owner's own email becomes the first Super Admin. */
export const handler: PostConfirmationTriggerHandler = async (event) => {
  if (event.triggerSource !== 'PostConfirmation_ConfirmSignUp') return event;
  const email = String(event.request.userAttributes.email ?? '').toLowerCase();
  const superEmail = String(process.env.SUPER_ADMIN_EMAIL ?? '').toLowerCase();
  const group = email && email === superEmail ? 'SUPER_ADMIN' : 'CUSTOMER';
  await cognito.send(new AdminAddUserToGroupCommand({ UserPoolId: event.userPoolId, Username: event.userName, GroupName: group }));
  return event;
};
