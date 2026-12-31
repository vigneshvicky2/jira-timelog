package io.github.vigneshvicky2.timelog.data

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext
import io.github.vigneshvicky2.timelog.formatDuration
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.time.LocalDate
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

class JiraException(val code: Int, message: String) : Exception(message)

data class Me(val accountId: String, val displayName: String, val email: String)

/**
 * Minimal Jira Cloud REST v3 client. [base] is https://<site> for an API key, or
 * https://api.atlassian.com/ex/jira/<cloudId> after Sign in with Atlassian; [site] is used for links.
 */
class JiraApi(private val site: String, private val base: String, private val auth: JiraAuth) {
    constructor(site: String, email: String, token: String) : this(site, "https://$site", BasicAuth(email, token))

    suspend fun myself(): Me = io {
        val o = JSONObject(request("GET", "/rest/api/3/myself"))
        Me(o.getString("accountId"), o.optString("displayName"), o.optString("emailAddress"))
    }

    suspend fun searchIssues(jql: String, limit: Int = 100): List<Issue> = io {
        val out = mutableListOf<Issue>()
        var next: String? = null
        do {
            val body = JSONObject()
                .put("jql", jql)
                .put("fields", JSONArray().put("summary"))
                .put("maxResults", minOf(100, limit - out.size))
            next?.let { body.put("nextPageToken", it) }
            val res = JSONObject(request("POST", "/rest/api/3/search/jql", body))
            val arr = res.optJSONArray("issues") ?: JSONArray()
            for (i in 0 until arr.length()) {
                val it = arr.getJSONObject(i)
                out += Issue(it.getString("key"), it.optJSONObject("fields")?.optString("summary").orEmpty())
            }
            next = res.optString("nextPageToken").takeIf { it.isNotEmpty() && !res.optBoolean("isLast", true) }
        } while (next != null && out.size < limit)
        out
    }

    /** All of the user's worklogs between [from] and [to] (inclusive), in the phone's time zone. */
    suspend fun worklogs(accountId: String, from: LocalDate, to: LocalDate, zone: ZoneId): List<Worklog> {
        val issues = searchIssues(
            "worklogAuthor = currentUser() AND worklogDate >= \"$from\" AND worklogDate <= \"$to\"", 300
        )
        val after = from.minusDays(1).atStartOfDay(zone).toInstant().toEpochMilli()
        val before = to.plusDays(2).atStartOfDay(zone).toInstant().toEpochMilli()
        val gate = Semaphore(6)
        return coroutineScope {
            issues.map { issue ->
                async { gate.withPermit { issueWorklogs(issue, accountId, after, before, zone) } }
            }.awaitAll().flatten()
        }.filter { it.date in from..to }
    }

    private suspend fun issueWorklogs(issue: Issue, accountId: String, after: Long, before: Long, zone: ZoneId) = io {
        val res = JSONObject(
            request("GET", "/rest/api/3/issue/${issue.key}/worklog?startedAfter=$after&startedBefore=$before&maxResults=5000")
        )
        val arr = res.optJSONArray("worklogs") ?: JSONArray()
        (0 until arr.length()).map { arr.getJSONObject(it) }
            .filter { it.optJSONObject("author")?.optString("accountId") == accountId }
            .map { w ->
                val started = OffsetDateTime.parse(w.getString("started"), STARTED).atZoneSameInstant(zone)
                Worklog(
                    id = w.getString("id"),
                    issueKey = issue.key,
                    issueSummary = issue.summary,
                    date = started.toLocalDate(),
                    start = started.toLocalTime(),
                    seconds = w.optLong("timeSpentSeconds"),
                    comment = adfText(w.opt("comment")).replace(Regex("\\s+"), " ").trim(),
                    created = runCatching { OffsetDateTime.parse(w.getString("created"), STARTED).toInstant() }.getOrNull(),
                )
            }
    }

    private var sprintField: String? = null

    /** Jira Cloud stores sprints in a custom field whose id differs per site; look it up once. */
    private fun findSprintField(): String? {
        sprintField?.let { return it }
        val arr = JSONArray(request("GET", "/rest/api/3/field"))
        for (i in 0 until arr.length()) {
            val f = arr.getJSONObject(i)
            if (f.optJSONObject("schema")?.optString("custom") == "com.pyxis.greenhopper.jira:gh-sprint") {
                sprintField = f.getString("id")
                return sprintField
            }
        }
        return null
    }

    /** Active sprints seen by the last [currentSprintIssues] call, with their dates. */
    @Volatile var activeSprints: List<SprintInfo> = emptyList(); private set

    /** Tickets assigned to the user in the currently active sprint(s), with the sprint name. */
    suspend fun currentSprintIssues(): List<Issue> = io {
        val seen = linkedMapOf<Long, SprintInfo>()
        val field = runCatching { findSprintField() }.getOrNull()
        val fields = JSONArray().put("summary").put("status").put("timetracking").put("timeoriginalestimate")
            .put("timeestimate").put("timespent").also { a -> field?.let { a.put(it) } }
        val body = JSONObject()
            .put("jql", "sprint in openSprints() AND assignee = currentUser() ORDER BY updated DESC")
            .put("fields", fields)
            .put("maxResults", 100)
        val res = JSONObject(request("POST", "/rest/api/3/search/jql", body))
        val arr = res.optJSONArray("issues") ?: JSONArray()
        (0 until arr.length()).map { arr.getJSONObject(it) }.map { o ->
            val f = o.optJSONObject("fields")
            val sprints = field?.let { f?.optJSONArray(it) }
            var name: String? = null
            var sprintId: Long? = null
            if (sprints != null) for (j in 0 until sprints.length()) {
                val s = sprints.optJSONObject(j) ?: continue
                if (s.optString("state") == "active") {
                    name = s.optString("name")
                    val id = s.optLong("id")
                    sprintId = id
                    seen.getOrPut(id) {
                        SprintInfo(id, name, instantOrNull(s.optString("startDate")), instantOrNull(s.optString("endDate")))
                    }
                }
            }
            val status = f?.optJSONObject("status")
            Issue(
                o.getString("key"), f?.optString("summary").orEmpty(), name,
                status = status?.optString("name").orEmpty(),
                statusCategory = status?.optJSONObject("statusCategory")?.optString("key").orEmpty(),
                tracking = f?.let { trackingOf(it) },
                sprintId = sprintId,
            )
        }.also { activeSprints = seen.values.toList() }
    }

    private fun instantOrNull(v: String?): java.time.Instant? =
        v?.takeIf { it.isNotBlank() }?.let { runCatching { java.time.OffsetDateTime.parse(it).toInstant() }.getOrNull() }

    /**
     * Each sprint has one unassigned "Time off" ticket that everyone logs leave against.
     * Prefer the one in the open sprint; fall back to the newest one that isn't done.
     */
    suspend fun timeOffIssue(projects: Collection<String>): Issue? {
        val scope = if (projects.isEmpty()) "" else "project in (${projects.joinToString(",")}) AND "
        val match = "(summary ~ \"\\\"time off\\\"\" OR summary ~ \"timeoff\")"
        return runCatching { searchIssues("${scope}sprint in openSprints() AND $match ORDER BY created DESC", 1) }
            .getOrNull()?.firstOrNull()
            ?: runCatching { searchIssues("${scope}$match AND statusCategory != Done ORDER BY created DESC", 1) }
                .getOrNull()?.firstOrNull()
    }

    suspend fun pickIssues(query: String): List<Issue> = io {
        val q = URLEncoder.encode(query, "UTF-8")
        val res = JSONObject(request("GET", "/rest/api/3/issue/picker?query=$q&showSubTasks=true&showSubTaskParent=true"))
        val out = mutableListOf<Issue>()
        val sections = res.optJSONArray("sections") ?: JSONArray()
        for (s in 0 until sections.length()) {
            val issues = sections.getJSONObject(s).optJSONArray("issues") ?: continue
            for (i in 0 until issues.length()) {
                val o = issues.getJSONObject(i)
                out += Issue(o.getString("key"), o.optString("summaryText"))
            }
        }
        out.distinctBy { it.key }
    }

    /** Full details for the long-press preview: status, people and the formatted description. */
    suspend fun issueDetails(key: String): IssueDetails = io {
        val o = JSONObject(
            request("GET", "/rest/api/3/issue/$key?fields=summary,description,status,priority,issuetype,assignee,reporter,labels,timetracking,timeoriginalestimate,timeestimate,timespent")
        )
        val f = o.optJSONObject("fields") ?: JSONObject()
        val status = f.optJSONObject("status")
        val labels = f.optJSONArray("labels")
        IssueDetails(
            key = o.getString("key"),
            summary = f.optString("summary"),
            type = f.optJSONObject("issuetype")?.optString("name").orEmpty(),
            status = status?.optString("name").orEmpty(),
            statusCategory = status?.optJSONObject("statusCategory")?.optString("key").orEmpty(),
            priority = f.optJSONObject("priority")?.optString("name")?.takeIf { it.isNotBlank() },
            assignee = f.optJSONObject("assignee")?.optString("displayName")?.takeIf { it.isNotBlank() },
            reporter = f.optJSONObject("reporter")?.optString("displayName")?.takeIf { it.isNotBlank() },
            labels = if (labels == null) emptyList() else (0 until labels.length()).map { labels.getString(it) },
            description = f.optJSONObject("description")?.let { adfBlocks(it) } ?: emptyList(),
            url = "https://$site/browse/${o.getString("key")}",
            tracking = trackingOf(f),
        )
    }

    private fun trackingOf(f: JSONObject): TimeTracking {
        val t = f.optJSONObject("timetracking") ?: JSONObject()
        fun num(o: JSONObject, name: String): Long? = if (o.has(name) && !o.isNull(name)) o.optLong(name) else null
        return TimeTracking(
            estimate = num(t, "originalEstimateSeconds") ?: num(f, "timeoriginalestimate"),
            remaining = num(t, "remainingEstimateSeconds") ?: num(f, "timeestimate"),
            spent = num(t, "timeSpentSeconds") ?: num(f, "timespent") ?: 0L,
        )
    }

    /**
     * Moves a ticket into its workflow's "in progress" status. Picks the transition whose target
     * status is in the In Progress category, preferring one actually named "In Progress".
     * Returns the new status name, or null when the workflow has no such transition.
     */
    suspend fun startProgress(key: String): String? = io {
        val arr = JSONObject(request("GET", "/rest/api/3/issue/$key/transitions")).optJSONArray("transitions") ?: JSONArray()
        val all = (0 until arr.length()).map { arr.getJSONObject(it) }
        val candidates = all.filter { it.optJSONObject("to")?.optJSONObject("statusCategory")?.optString("key") == "indeterminate" }
        val pick = candidates.firstOrNull { it.optJSONObject("to")?.optString("name").orEmpty().contains("progress", true) }
            ?: candidates.firstOrNull() ?: return@io null
        request("POST", "/rest/api/3/issue/$key/transitions", JSONObject().put("transition", JSONObject().put("id", pick.getString("id"))))
        pick.optJSONObject("to")?.optString("name")
    }

    suspend fun issue(key: String): Issue = io {
        val o = JSONObject(request("GET", "/rest/api/3/issue/$key?fields=summary"))
        Issue(o.getString("key"), o.optJSONObject("fields")?.optString("summary").orEmpty())
    }

    /** Ids of worklogs this client created, so they are never mistaken for a lost one. */
    private val created = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()

    /**
     * Logs one entry. Refuses tickets that are still To Do (checked live, so a stale draft can't slip
     * through) unless [allowTodo]. If an earlier try ended without an answer ([Draft.attempt]), looks
     * for its worklog first and doesn't send it again. [onAttempt] lets the caller keep that state
     * with the draft; it runs before anything is sent.
     */
    suspend fun addWorklog(
        d: Draft, zone: ZoneId, accountId: String,
        allowTodo: Boolean = false, known: Set<String> = emptySet(), onAttempt: suspend (Attempt?) -> Unit = {},
    ) {
        d.attempt?.let { a ->
            val at = a.date.atTime(a.start).atZone(zone).toInstant().toEpochMilli()
            val logs = try {
                issueWorklogs(Issue(a.key, ""), accountId, at - 60_000, at + 60_000, zone)
            } catch (e: JiraException) {
                if (e.code == 404) emptyList() else throw e // the ticket is gone: nothing to find
            }
            val hit = a.findIn(logs)
            if (hit != null) created += hit.id
            if (hit != null && a.matches(d)) return
            onAttempt(null)
            if (hit != null) throw JiraException(
                409, "Jira already saved ${formatDuration(a.seconds)} on ${a.key} from your last try. Retry to log this one as well, or remove it.",
            )
        }
        if (!allowTodo) {
            val status = io { JSONObject(request("GET", "/rest/api/3/issue/${d.issue.key}?fields=status")) }
                .optJSONObject("fields")?.optJSONObject("status")
            if (status?.optJSONObject("statusCategory")?.optString("key") == "new") throw JiraException(
                409, "${d.issue.key} is still ${status.optString("name").ifBlank { "To Do" }}. Move it to In Progress before logging time.",
            )
        }
        onAttempt(Attempt.of(d, known + created))
        try {
            created += postWorklog(d, zone)
        } catch (e: JiraException) {
            // Jira answered no, so nothing was saved. Timeouts and server errors leave it unknown.
            if (e.code != 408 && e.code < 500) onAttempt(null)
            throw e
        }
    }

    /** Returns the new worklog's id. */
    private suspend fun postWorklog(d: Draft, zone: ZoneId): String = io {
        val started = d.date.atTime(d.start).atZone(zone).format(STARTED)
        val body = JSONObject()
            .put("timeSpentSeconds", d.seconds)
            .put("started", started)
        if (d.comment.isNotBlank()) body.put("comment", adf(d.comment))
        JSONObject(request("POST", "/rest/api/3/issue/${d.issue.key}/worklog", body)).optString("id")
    }

    suspend fun deleteWorklog(issueKey: String, id: String) = io {
        request("DELETE", "/rest/api/3/issue/$issueKey/worklog/$id")
        Unit
    }

    // --- plumbing ---

    private suspend fun <T> io(block: suspend () -> T): T = withContext(Dispatchers.IO) { block() }

    /** One call, retried once after a 401 if the credential could be refreshed. */
    private fun request(method: String, path: String, body: JSONObject? = null): String = try {
        requestOnce(method, path, body)
    } catch (e: JiraException) {
        if (e.code == 401 && auth.recover()) requestOnce(method, path, body) else throw e
    }

    private fun requestOnce(method: String, path: String, body: JSONObject?): String {
        val header = auth.header()
        val conn = (URL("$base$path").openConnection() as HttpURLConnection).apply {
            requestMethod = method
            connectTimeout = 15_000
            readTimeout = 30_000
            setRequestProperty("Authorization", header)
            setRequestProperty("Accept", "application/json")
            if (body != null) {
                doOutput = true
                setRequestProperty("Content-Type", "application/json")
            }
        }
        try {
            if (body != null) conn.outputStream.use { it.write(body.toString().toByteArray()) }
            val code = conn.responseCode
            val text = (if (code in 200..299) conn.inputStream else conn.errorStream)
                ?.bufferedReader()?.use { it.readText() }.orEmpty()
            if (code !in 200..299) throw JiraException(code, errorMessage(code, text))
            return text
        } finally {
            conn.disconnect()
        }
    }

    private fun errorMessage(code: Int, text: String): String {
        if (code == 401) return auth.unauthorizedMessage
        if (code == 403) return "Jira says you don't have permission for this."
        if (code == 404) return "That ticket no longer exists, or you can't see it."
        if (code == 429) return "Jira is busy. Wait a moment and retry."
        if (code >= 500) return "Jira had a problem ($code). Retry in a moment."
        val parsed = runCatching {
            val o = JSONObject(text)
            val msgs = mutableListOf<String>()
            o.optJSONArray("errorMessages")?.let { a -> for (i in 0 until a.length()) msgs += a.getString(i) }
            o.optJSONObject("errors")?.let { e -> e.keys().forEach { k -> msgs += e.getString(k) } }
            msgs.joinToString(" ")
        }.getOrNull()
        return parsed?.takeIf { it.isNotBlank() } ?: "Jira returned an error ($code)."
    }

    companion object {
        /** Client for an account signed in with Atlassian. */
        fun oauth(store: Store) =
            JiraApi(store.site, "https://api.atlassian.com/ex/jira/${store.cloudId}", OAuthSession(store))

        val STARTED: DateTimeFormatter = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ss.SSSZ")

        private fun adf(text: String) = JSONObject()
            .put("type", "doc").put("version", 1)
            .put("content", JSONArray().apply {
                text.trim().lines().forEach { line ->
                    put(JSONObject().put("type", "paragraph").put("content", JSONArray().apply {
                        if (line.isNotBlank()) put(JSONObject().put("type", "text").put("text", line))
                    }))
                }
            })

        // ---- ADF (Atlassian Document Format) -> simple blocks ----

        private fun JSONObject.children(): List<JSONObject> {
            val a = optJSONArray("content") ?: return emptyList()
            return (0 until a.length()).mapNotNull { a.optJSONObject(it) }
        }

        private fun hasText(s: List<Span>) = s.any { it.text.isNotBlank() }

        /** Inline nodes -> styled spans. */
        private fun spans(node: JSONObject): List<Span> = node.children().flatMap { n ->
            val attrs = n.optJSONObject("attrs")
            when (n.optString("type")) {
                "text" -> {
                    val marks = n.optJSONArray("marks")
                    val types = if (marks == null) emptyList() else (0 until marks.length()).map { marks.getJSONObject(it) }
                    fun has(t: String) = types.any { it.optString("type") == t }
                    listOf(
                        Span(
                            text = n.optString("text"),
                            bold = has("strong"),
                            italic = has("em"),
                            code = has("code"),
                            strike = has("strike"),
                            link = types.firstOrNull { it.optString("type") == "link" }?.optJSONObject("attrs")?.optString("href"),
                        )
                    )
                }
                "hardBreak" -> listOf(Span("\n"))
                "mention" -> listOf(Span(attrs?.optString("text")?.ifBlank { null } ?: "@someone", bold = true))
                "emoji" -> listOf(Span(attrs?.let { it.optString("text").ifBlank { it.optString("shortName") } }.orEmpty()))
                "inlineCard", "blockCard" -> attrs?.optString("url")?.takeIf { it.isNotBlank() }?.let { listOf(Span(it, link = it)) } ?: emptyList()
                "status" -> listOf(Span(attrs?.optString("text").orEmpty().uppercase(), bold = true))
                else -> spans(n)
            }
        }

        private fun plain(node: JSONObject): String = spans(node).joinToString("") { it.text }

        fun adfBlocks(doc: JSONObject): List<DescBlock> {
            val out = mutableListOf<DescBlock>()
            fun walk(node: JSONObject, depth: Int) {
                for (n in node.children()) when (n.optString("type")) {
                    "paragraph" -> spans(n).takeIf(::hasText)?.let { out += DescBlock.Paragraph(it) }
                    "heading" -> out += DescBlock.Heading(spans(n), n.optJSONObject("attrs")?.optInt("level", 3) ?: 3)
                    "bulletList", "orderedList" -> {
                        val ordered = n.optString("type") == "orderedList"
                        var i = n.optJSONObject("attrs")?.optInt("order", 1) ?: 1
                        for (item in n.children()) {
                            val marker = if (ordered) "${i++}." else if (depth == 0) "•" else "◦"
                            val parts = item.children()
                            val first = parts.firstOrNull { it.optString("type") == "paragraph" }
                            out += DescBlock.Item(first?.let { spans(it) } ?: emptyList(), marker, depth)
                            for (p in parts) if (p !== first) walk(JSONObject().put("content", JSONArray().put(p)), depth + 1)
                        }
                    }
                    "taskList" -> for (item in n.children()) {
                        val done = item.optJSONObject("attrs")?.optString("state") == "DONE"
                        out += DescBlock.Item(spans(item), if (done) "☑" else "☐", depth)
                    }
                    "codeBlock" -> out += DescBlock.Code(plain(n))
                    "blockquote", "panel" -> for (c in n.children()) spans(c).takeIf(::hasText)?.let { out += DescBlock.Quote(it) }
                    "rule" -> out += DescBlock.Rule
                    "mediaSingle", "mediaGroup" -> out += DescBlock.Paragraph(listOf(Span("📎 Attachment: open in Jira to view", italic = true)))
                    "table" -> for (row in n.children()) {
                        val cells = row.children().joinToString("  |  ") { cell -> cell.children().joinToString(" ") { plain(it) }.trim() }
                        if (cells.isNotBlank()) out += DescBlock.Paragraph(listOf(Span(cells)))
                    }
                    "expand", "nestedExpand", "layoutSection", "layoutColumn" -> walk(n, depth)
                    else -> spans(n).takeIf(::hasText)?.let { out += DescBlock.Paragraph(it) }
                }
            }
            walk(doc, 0)
            return out
        }

        private fun adfText(node: Any?): String = when (node) {
            is JSONObject -> if (node.optString("type") == "text") node.optString("text") else adfText(node.optJSONArray("content"))
            is JSONArray -> (0 until node.length()).joinToString(" ") { adfText(node.get(it)) }
            is String -> node
            else -> ""
        }
    }
}
