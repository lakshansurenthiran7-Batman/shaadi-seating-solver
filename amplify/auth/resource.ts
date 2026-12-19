import { defineAuth } from '@aws-amplify/backend';
import { postConfirmation } from './post-confirmation/resource';

/**
 * Amazon Cognito: email + password accounts, email verification codes,
 * forgot / reset password, and three roles as user groups.
 */
export const auth = defineAuth({
  loginWith: {
    email: {
      verificationEmailStyle: 'CODE',
      verificationEmailSubject: 'Your SHAADI verification code',
      verificationEmailBody: (code) => `Welcome to SHAADI. Your verification code is ${code()}`,
    },
  },
  userAttributes: {
    fullname: { required: false, mutable: true },
    phoneNumber: { required: false, mutable: true },
  },
  groups: ['SUPER_ADMIN', 'HALL_ADMIN', 'CUSTOMER'],
  triggers: { postConfirmation },
  access: (allow) => [allow.resource(postConfirmation).to(['addUserToGroup'])],
});
