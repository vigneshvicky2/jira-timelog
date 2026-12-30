package io.github.vigneshvicky2.timelog.data

import java.time.Instant
import java.time.LocalDate
import java.time.LocalTime

/**
 * What was being sent when a draft last went to Jira, kept with the draft until the outcome is
 * known. If the reply never arrived, the next try looks for this worklog before sending again.
 */
data class Attempt(
    val at: Instant,
    val key: String,
    val date: LocalDate,
    val start: LocalTime,
    val seconds: Long,
    val comment: String,
    /** Worklogs that were already on that ticket and day, so they can't be this one. */
    val known: Set<String>,
) {
    /** The worklog this attempt created, or null. Our clock and Jira's may differ a little. */
    fun findIn(logs: List<Worklog>): Worklog? = logs.firstOrNull { w ->
        w.id !in known && w.date == date && w.start == start && w.seconds == seconds &&
            squash(w.comment) == comment && (w.created == null || w.created >= at.minusSeconds(600))
    }

    /** False when the draft was edited after this was sent. */
    fun matches(d: Draft) = key == d.issue.key && date == d.date && start == d.start &&
        seconds == d.seconds && comment == squash(d.comment)

    companion object {
        fun of(d: Draft, known: Set<String>) =
            Attempt(Instant.now(), d.issue.key, d.date, d.start, d.seconds, squash(d.comment), known)

        private fun squash(t: String) = t.replace(Regex("\\s+"), " ").trim()
    }
}
