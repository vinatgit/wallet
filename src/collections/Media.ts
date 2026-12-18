import path from 'path'
import type { CollectionConfig } from 'payload'

export const Media: CollectionConfig = {
  slug: 'media',
  access: {
    create: ({ req }) => Boolean(req.user),
    delete: ({ req }) => Boolean(req.user),
    read: ({ req }) => Boolean(req.user),
    update: ({ req }) => Boolean(req.user),
  },
  fields: [{ name: 'alt', type: 'text', required: true }],
  upload: {
    // The desktop app keeps uploads in its data folder (WALLET_UPLOADS_DIR); Docker and
    // `pnpm dev` use uploads/ in the project folder.
    staticDir: process.env.WALLET_UPLOADS_DIR || path.resolve(process.cwd(), 'uploads'),
  },
}
