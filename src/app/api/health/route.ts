import { getDb } from '@/db'
import { accountCount } from '@/lib/auth'

// The desktop app and the tests wait for this to answer before opening the dashboard. The
// database is migrated before the server answers anything (src/instrumentation.ts).
export const dynamic = 'force-dynamic'

export async function GET() {
  return Response.json({ ok: true, hasAccount: (await accountCount(getDb())) > 0 })
}
