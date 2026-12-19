import { a, defineData, type ClientSchema } from '@aws-amplify/backend';
import { startReseat } from '../functions/start-reseat/resource';
import { getReseat } from '../functions/get-reseat/resource';

/**
 * The website talks to AWS through this AppSync API:
 *  - reseat(payload)            starts a Step Functions run for a late RSVP
 *  - reseatStatus(executionArn) reports the run's progress and the new seating plan
 */
const schema = a.schema({
  reseat: a
    .mutation()
    .arguments({ payload: a.json().required() })
    .returns(a.json())
    .authorization((allow) => [allow.publicApiKey()])
    .handler(a.handler.function(startReseat)),
  reseatStatus: a
    .query()
    .arguments({ executionArn: a.string().required() })
    .returns(a.json())
    .authorization((allow) => [allow.publicApiKey()])
    .handler(a.handler.function(getReseat)),
});

export type Schema = ClientSchema<typeof schema>;

export const data = defineData({
  schema,
  authorizationModes: {
    defaultAuthorizationMode: 'apiKey',
    apiKeyAuthorizationMode: { expiresInDays: 365 },
  },
});
