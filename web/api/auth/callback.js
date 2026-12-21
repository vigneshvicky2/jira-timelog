// GET /api/auth/callback?code&state: Atlassian sends the person back here after consent.
// Checks the state, swaps the code for tokens, picks the Jira site and stores the encrypted session cookie.
import { clearState, enabled, exchangeCode, jiraSites, readState, redirect, sealAppCode, sessionCookies } from '../_lib/oauth.js'

const PKG = 'io.github.vigneshvicky2.timelog'

const fail = (request, message, app) =>
  app ? toApp(request, { error: message }) : redirect(`/?auth_error=${encodeURIComponent(message)}`, [clearState(request)])

/** Hands the result to the Android app through stint://auth (a page, since browsers may not follow a 302 to an app). */
function toApp(request, params) {
  const q = new URLSearchParams(params).toString()
  const intent = `intent://auth?${q}#Intent;scheme=stint;package=${PKG};end`
  const plain = `stint://auth?${q}`
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Back to Stint</title><style>
body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,sans-serif;background:#f6f4ef;color:#16151f}
.c{text-align:center;padding:32px}.l{width:72px;height:72px;border-radius:22px;margin:0 auto 18px}
a{display:inline-block;margin-top:18px;padding:16px 28px;border-radius:18px;background:#2f55e4;color:#fff;font-weight:700;text-decoration:none}
p{color:#64605a}</style></head><body><div class="c"><img class="l" src="/favicon.svg" alt="">
<h2>${params.error ? 'Sign-in didn’t finish' : 'Signed in'}</h2><p>${params.error ? 'Go back to Stint and try again.' : 'Returning you to the Stint app…'}</p>
<a id="go" href="${intent}">Open Stint</a></div>
<script>var i=${JSON.stringify(intent)},p=${JSON.stringify(plain)};location.href=/android/i.test(navigator.userAgent)?i:p</script>
</body></html>`
  const headers = new Headers({ 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' })
  headers.append('set-cookie', clearState(request))
  return new Response(html, { status: 200, headers })
}

export async function GET(request) {
  if (!enabled()) return fail(request, 'Atlassian sign-in is not configured on this server.')
  const url = new URL(request.url)
  if (url.searchParams.get('error')) {
    return fail(request, url.searchParams.get('error_description') || 'Sign-in was cancelled.', readState(request)?.app === 'android')
  }
  const saved = readState(request)
  const app = saved?.app === 'android'
  const code = url.searchParams.get('code')
  if (!code || !saved || saved.state !== url.searchParams.get('state')) {
    return fail(request, 'Sign-in expired or was started in another tab. Try again.', app)
  }
  try {
    const session = await exchangeCode(request, code)
    const sites = await jiraSites(session.at)
    if (!sites.length) return fail(request, "Your Atlassian account didn't grant Stint access to any Jira site.", app)
    const pick = sites.find((s) => s.site === saved.site) || sites[0]
    session.cloudId = pick.cloudId
    session.site = pick.site
    if (app) return toApp(request, { code: sealAppCode(session, saved.challenge) })
    return redirect('/?auth=ok', [clearState(request), ...sessionCookies(request, session)])
  } catch (e) {
    return fail(request, e.message || 'Sign-in failed.', app)
  }
}
