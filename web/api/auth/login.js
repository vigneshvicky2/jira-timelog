// GET /api/auth/login[?site=your-team.atlassian.net] → Atlassian's consent screen.
// The Android app adds ?app=android&challenge=<base64url sha256 of its PKCE verifier>.
import { authorizeUrl, enabled, json, newState, redirect } from '../_lib/oauth.js'

export function GET(request) {
  if (!enabled()) return json({ error: 'Atlassian sign-in is not configured on this server.' }, 501)
  const q = new URL(request.url).searchParams
  const app = q.get('app') === 'android' ? 'android' : null
  const challenge = q.get('challenge') || ''
  if (app && !/^[A-Za-z0-9_-]{43}$/.test(challenge)) return json({ error: 'Missing or invalid PKCE challenge.' }, 400)
  const site = (q.get('site') || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
  const { state, cookie } = newState(request, { site, app, challenge: app ? challenge : null })
  return redirect(authorizeUrl(request, state), [cookie])
}
