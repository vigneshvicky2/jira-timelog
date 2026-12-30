package io.github.vigneshvicky2.timelog

import io.github.vigneshvicky2.timelog.data.Attempt
import io.github.vigneshvicky2.timelog.data.Draft
import io.github.vigneshvicky2.timelog.data.Issue
import io.github.vigneshvicky2.timelog.data.Worklog
import io.github.vigneshvicky2.timelog.data.stackStarts
import org.junit.Assert.assertEquals
import org.junit.Test
import java.time.LocalDate
import java.time.LocalTime

class StackTest {
    private val day = LocalDate.of(2026, 12, 30)
    private fun t(s: String) = LocalTime.parse(s)
    private fun d(id: Long, hours: Double, start: String = "10:00", auto: Boolean = true, meeting: String? = null) =
        Draft(id, day, Issue("AB-$id", ""), (hours * 3600).toLong(), t(start), "", meeting, autoStart = auto)

    @Test fun ticketsFollowEachOther() =
        assertEquals(mapOf(1L to t("10:00"), 2L to t("12:00")), stackStarts(listOf(d(1, 2.0), d(2, 1.5)), emptyList()))

    @Test fun goesAroundMeetingsChosenTimesAndLogs() {
        val drafts = listOf(d(1, 2.0), d(9, 1.0, "11:00", meeting = "m"), d(8, 1.0, "12:00", auto = false), d(2, 1.0))
        val log = Worklog("w", "AB-7", "", day, t("15:00"), 1800, "")
        assertEquals(mapOf(1L to t("13:00"), 2L to t("10:00")), stackStarts(drafts, listOf(log)))
    }

    @Test fun maybeSentKeepsItsTime() {
        val sent = d(1, 1.0).let { it.copy(attempt = Attempt.of(it, emptySet())) }
        assertEquals(mapOf(2L to t("11:00")), stackStarts(listOf(sent, d(2, 1.0)), emptyList()))
    }

    @Test fun longDayUsesTheMorning() =
        assertEquals(
            mapOf(1L to t("10:00"), 2L to t("00:00"), 3L to t("10:00")),
            stackStarts(listOf(d(1, 13.0), d(2, 2.0), d(3, 9.0)), emptyList()),
        )
}
