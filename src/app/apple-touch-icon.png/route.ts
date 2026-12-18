import { appIconResponse } from '@/lib/app-icon'

// The icon iPhone uses for "Add to Home Screen". Safari also looks for this exact path on pages
// that don't link an icon, such as the login page, which Payload renders.
export function GET() {
  return appIconResponse(180)
}
