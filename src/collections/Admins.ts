import type { CollectionConfig } from 'payload'

export const Admins: CollectionConfig = {
  slug: 'admins',
  auth: {
    // The app is served over plain http on this Mac only (http://wallet.localhost), so the
    // login cookie mustn't be secure-only.
    cookies: { secure: false, sameSite: 'Lax' },
  },
  admin: { useAsTitle: 'name', defaultColumns: ['name', 'email'] },
  access: {
    create: async ({ req }) => Boolean(req.user) || (await req.payload.count({ collection: 'admins', overrideAccess: true })).totalDocs === 0,
    delete: ({ req }) => Boolean(req.user),
    read: ({ req }) => Boolean(req.user),
    update: ({ req }) => Boolean(req.user),
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      // Enforced in validation rather than as a NOT NULL column, so accounts created
      // before this field existed keep working until a name is added.
      validate: (value: string | null | undefined) => (value && value.trim() ? true : 'Please enter your name.'),
      admin: { description: 'Shown in the Wallet dashboard.' },
    },
  ],
}
