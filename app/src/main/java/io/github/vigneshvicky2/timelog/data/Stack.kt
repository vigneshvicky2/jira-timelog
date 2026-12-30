package io.github.vigneshvicky2.timelog.data

import java.time.LocalTime

private const val DAY = 24 * 3600L
private const val FIRST = 10 * 3600L

/**
 * Start times for one day's entries, so tickets follow each other from 10:00 instead of all starting
 * then. Only entries whose time the user hasn't chosen ([Draft.autoStart]) move; each takes the first
 * gap it fits in, around logged time and the other entries. Entries that may already have been sent
 * keep their time, because that is how they are recognised. If the evening runs out, the morning
 * before 10:00 is used; an entry that fits nowhere stays at 10:00. Same rules as web/src/lib/stack.js.
 */
fun stackStarts(drafts: List<Draft>, logs: List<Worklog>): Map<Long, LocalTime> {
    fun movable(d: Draft) = d.autoStart && d.meetingKey == null && d.attempt == null
    fun span(start: LocalTime, seconds: Long) = start.toSecondOfDay().toLong().let { it to it + seconds }
    val busy = (logs.map { span(it.start, it.seconds) } + drafts.filterNot(::movable).map { span(it.start, it.seconds) }).toMutableList()
    fun place(seconds: Long, from: Long): Long? {
        var t = from
        for ((a, b) in busy.sortedBy { it.first }) if (a < t + seconds && b > t) t = (b + 59) / 60 * 60
        return t.takeIf { it + seconds <= DAY }
    }
    return drafts.filter(::movable).associate { d ->
        val t = place(d.seconds, FIRST) ?: place(d.seconds, 0) ?: FIRST
        busy += t to t + d.seconds
        d.id to LocalTime.ofSecondOfDay(t)
    }
}
