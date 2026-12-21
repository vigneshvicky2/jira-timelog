// GET    /api/auth/session → { enabled, signedIn, site }   (never returns tokens)
// POST   /api/auth/session → refreshes the access token, same answer
// DELETE /api/auth/session → signs out (clears the cookies)
import { clearSession, enabled, json, readSession, refreshSession, sessionCookies } from '../_lib/oauth.js'

export function GET(request) {
  const s = enabled() ? readSession(request) : null
  return json({ enabled: enabled(), signedIn: !!s, site: s?.site || null })
}

export async function POST(request) {
  if (!enabled()) return json({ error: 'not_configured' }, 501)
  if (request.headers.get('x-stint') !== '1') return json({ error: 'forbidden' }, 403)
  const s = readSession(request)
  if (!s) return json({ error: 'signed_out' }, 401)
  try {
    const next = await refreshSession(s)
    return json({ enabled: true, signedIn: true, site: next.site }, 200, sessionCookies(request, next))
  } catch (e) {
    // Refresh token revoked or expired: the person has to sign in again.
    if (e.status === 400 || e.status === 401 || e.status === 403) {
      return json({ error: 'signed_out' }, 401, clearSession(request))
    }
    return json({ error: e.message }, 502)
  }
}

export function DELETE(request) {
  if (request.headers.get('x-stint') !== '1') return json({ error: 'forbidden' }, 403)
  return json({ signedIn: false }, 200, clearSession(request))
}
