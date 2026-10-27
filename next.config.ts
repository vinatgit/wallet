import { withPayload } from '@payloadcms/next/withPayload'
import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  output: 'standalone',
  experimental: {
    // Statement CSVs are uploaded through a server action; the default limit is 1 MB.
    serverActions: { bodySizeLimit: '10mb' },
  },
}

export default withPayload(nextConfig)
