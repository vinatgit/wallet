import { appIconResponse } from '@/lib/app-icon'

// The icon iPhone uses for "Add to Home Screen". Safari also looks for this exact path on pages
// that don't link an icon, such as the API routes.
export function GET() {
  return appIconResponse(180)
}
