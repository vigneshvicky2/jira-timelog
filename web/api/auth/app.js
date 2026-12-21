// Android app token endpoints (see api/_lib/oauth.js, "Android app hand-off").
// POST /api/auth/app  { action: 'token',   code, verifier } → { accessToken, expiresAt, cloudId, site, handle }
// POST /api/auth/app  { action: 'refresh', handle }         → same shape, with a new handle (refresh tokens rotate)
import { appSession, enabled, json, openAppCode, openHandle, refreshSession } from '../_lib/oauth.js'

export async function POST(request) {
  if (!enabled()) return json({ error: 'not_configured' }, 501)
  const body = await request.json().catch(() => ({}))
  if (body.action === 'token') {
    const session = openAppCode(String(body.code || ''), String(body.verifier || ''))
    if (!session) return json({ error: 'invalid_code', message: 'Sign-in expired. Try again.' }, 400)
    return json(appSession(session))
  }
  if (body.action === 'refresh') {
    const h = openHandle(String(body.handle || ''))
    if (!h) return json({ error: 'signed_out' }, 401)
    try {
      return json(appSession(await refreshSession(h)))
    } catch (e) {
      if (e.status === 400 || e.status === 401 || e.status === 403) return json({ error: 'signed_out' }, 401)
      return json({ error: 'upstream', message: e.message }, 502)
    }
  }
  return json({ error: 'bad_request' }, 400)
}
