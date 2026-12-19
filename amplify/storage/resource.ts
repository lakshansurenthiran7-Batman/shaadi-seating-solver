import { defineStorage } from '@aws-amplify/backend';

/** Amazon S3: hall photographs. Anyone can view them; only admins upload or delete. */
export const storage = defineStorage({
  name: 'shaadiHallPhotos',
  access: (allow) => ({
    'halls/*': [
      allow.guest.to(['read']),
      allow.authenticated.to(['read']),
      allow.groups(['SUPER_ADMIN', 'HALL_ADMIN']).to(['read', 'write', 'delete']),
    ],
  }),
});
