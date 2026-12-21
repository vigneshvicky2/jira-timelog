package io.github.vigneshvicky2.timelog.data

import android.util.Base64
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom

/**
 * "Sign in with Atlassian" (OAuth 2.0 3LO) through Stint's server, so nobody pastes an API token.
 *
 * The app opens the server's login page with a PKCE challenge; after consent the server sends a
 * short-lived code back to stint://auth, and the app swaps it (with the verifier that never left the
 * phone) for an access token plus an opaque handle. The client secret and the refresh token stay on
 * the server: the handle is the refresh token sealed with the server's key, usable only through it.
 */
object AtlassianAuth {
    const val SERVER = "https://jira-timelog.vercel.app"
    const val SCHEME = "stint"
    const val EXPIRED = "Your Atlassian sign-in expired. Open Settings, disconnect, and sign in again."

    data class Session(val accessToken: String, val expiresAt: Long, val cloudId: String, val site: String, val handle: String)

    fun newVerifier(): String = b64(ByteArray(32).also { SecureRandom().nextBytes(it) })

    fun challenge(verifier: String): String =
        b64(MessageDigest.getInstance("SHA-256").digest(verifier.toByteArray(Charsets.US_ASCII)))

    fun loginUrl(verifier: String) =
        "$SERVER/api/auth/login?app=android&challenge=${URLEncoder.encode(challenge(verifier), "UTF-8")}"

    /** Blocking: call off the main thread. */
    fun exchange(code: String, verifier: String): Session =
        post(JSONObject().put("action", "token").put("code", code).put("verifier", verifier))

    /** Blocking: call off the main thread. Throws [JiraException] 401 when the sign-in is gone. */
    fun refresh(handle: String): Session = post(JSONObject().put("action", "refresh").put("handle", handle))

    private fun post(body: JSONObject): Session {
        val conn = (URL("$SERVER/api/auth/app").openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 15_000
            readTimeout = 30_000
            doOutput = true
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("Accept", "application/json")
        }
        try {
            conn.outputStream.use { it.write(body.toString().toByteArray()) }
            val code = conn.responseCode
            val text = (if (code in 200..299) conn.inputStream else conn.errorStream)
                ?.bufferedReader()?.use { it.readText() }.orEmpty()
            val o = runCatching { JSONObject(text) }.getOrDefault(JSONObject())
            when {
                code in 200..299 -> return Session(
                    accessToken = o.getString("accessToken"),
                    expiresAt = o.getLong("expiresAt"),
                    cloudId = o.getString("cloudId"),
                    site = o.getString("site"),
                    handle = o.getString("handle"),
                )
                code == 401 -> throw JiraException(401, EXPIRED)
                code == 400 -> throw JiraException(400, o.optString("message").ifBlank { "Sign-in expired. Try again." })
                else -> throw JiraException(code, "Stint's sign-in service had a problem ($code). Retry in a moment.")
            }
        } finally {
            conn.disconnect()
        }
    }

    private fun b64(b: ByteArray) = Base64.encodeToString(b, Base64.URL_SAFE or Base64.NO_WRAP or Base64.NO_PADDING)
}

/** How [JiraApi] authenticates: a fixed Basic header, or an Atlassian session that refreshes itself. */
interface JiraAuth {
    fun header(): String
    /** Called after a 401; returns true when a fresh credential is ready and the call should be retried. */
    fun recover(): Boolean = false
    val unauthorizedMessage: String
}

class BasicAuth(email: String, token: String) : JiraAuth {
    private val value = "Basic " + Base64.encodeToString("$email:$token".toByteArray(), Base64.NO_WRAP)
    override fun header() = value
    override val unauthorizedMessage = "That API key didn't work. Check it and try again."
}

/** Keeps the access token fresh. One refresh at a time: Atlassian rotates refresh tokens. */
class OAuthSession(private val store: Store) : JiraAuth {
    private val lock = Any()

    override fun header(): String = synchronized(lock) {
        if (store.oauthExpiresAt < System.currentTimeMillis() + 60_000) refreshLocked()
        "Bearer " + (store.oauthAccess ?: throw JiraException(401, AtlassianAuth.EXPIRED))
    }

    override fun recover(): Boolean = synchronized(lock) { runCatching { refreshLocked() }.isSuccess }

    override val unauthorizedMessage = AtlassianAuth.EXPIRED

    private fun refreshLocked() {
        val handle = store.oauthHandle ?: throw JiraException(401, AtlassianAuth.EXPIRED)
        store.saveOAuth(AtlassianAuth.refresh(handle))
    }
}
