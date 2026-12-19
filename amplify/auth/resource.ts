import { defineAuth, secret } from '@aws-amplify/backend';
import { postConfirmation } from './post-confirmation/resource';

/**
 * Amazon Cognito: email + password accounts, email verification codes,
 * forgot / reset password, three roles as user groups, and optional
 * "Continue with Google / Apple / Facebook / Amazon".
 *
 * Social sign-in is switched on per provider with Amplify environment variables, so the site
 * still deploys before any provider is set up:
 *   SOCIAL_PROVIDERS = google,apple,facebook,amazon   (any of them)
 *   SITE_URL         = https://main.<app-id>.amplifyapp.com   (or your own domain)
 * and the provider's keys stored as Amplify secrets (Amplify console → Hosting → Secrets):
 *   Google:   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET
 *   Apple:    APPLE_SERVICES_ID, APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY
 *   Facebook: FACEBOOK_APP_ID, FACEBOOK_APP_SECRET
 *   Amazon:   AMAZON_CLIENT_ID, AMAZON_CLIENT_SECRET
 */
const enabled = new Set((process.env.SOCIAL_PROVIDERS ?? '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean));
const site = (process.env.SITE_URL ?? '').replace(/\/+$/, '');
const urls = [site && `${site}/`, 'http://localhost:5173/'].filter(Boolean) as string[];
const profile = { email: 'email', fullname: 'name' } as const;

const externalProviders = enabled.size
  ? {
      ...(enabled.has('google') ? { google: { clientId: secret('GOOGLE_CLIENT_ID'), clientSecret: secret('GOOGLE_CLIENT_SECRET'), scopes: ['openid', 'email', 'profile'], attributeMapping: profile } } : {}),
      ...(enabled.has('apple') ? { signInWithApple: { clientId: secret('APPLE_SERVICES_ID'), teamId: secret('APPLE_TEAM_ID'), keyId: secret('APPLE_KEY_ID'), privateKey: secret('APPLE_PRIVATE_KEY'), scopes: ['email', 'name'], attributeMapping: profile } } : {}),
      ...(enabled.has('facebook') ? { facebook: { clientId: secret('FACEBOOK_APP_ID'), clientSecret: secret('FACEBOOK_APP_SECRET'), scopes: ['email', 'public_profile'], attributeMapping: profile } } : {}),
      ...(enabled.has('amazon') ? { loginWithAmazon: { clientId: secret('AMAZON_CLIENT_ID'), clientSecret: secret('AMAZON_CLIENT_SECRET'), scopes: ['profile'], attributeMapping: profile } } : {}),
      callbackUrls: urls,
      logoutUrls: urls,
    }
  : undefined;

export const auth = defineAuth({
  loginWith: {
    email: {
      verificationEmailStyle: 'CODE',
      verificationEmailSubject: 'Your SHAADI verification code',
      verificationEmailBody: (code) => `Welcome to SHAADI. Your verification code is ${code()}`,
    },
    ...(externalProviders ? { externalProviders } : {}),
  },
  userAttributes: {
    fullname: { required: false, mutable: true },
    phoneNumber: { required: false, mutable: true },
  },
  groups: ['SUPER_ADMIN', 'HALL_ADMIN', 'CUSTOMER'],
  // Runs for email sign-ups and for the first Google / Apple / Facebook / Amazon sign-in alike.
  triggers: { postConfirmation },
  access: (allow) => [allow.resource(postConfirmation).to(['addUserToGroup'])],
});
