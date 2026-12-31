package io.github.vigneshvicky2.timelog

import io.github.vigneshvicky2.timelog.data.Issue
import io.github.vigneshvicky2.timelog.data.SprintInfo
import io.github.vigneshvicky2.timelog.data.Team
import io.github.vigneshvicky2.timelog.data.markOtherTeams
import io.github.vigneshvicky2.timelog.data.resolveTeam
import io.github.vigneshvicky2.timelog.data.teamSprint
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.Instant

class TeamTest {
    private val mission = SprintInfo(1, "Mission 2027", end = Instant.parse("2027-01-13T10:00:00Z"))
    private val zirSprint = SprintInfo(2, "ZIR Q4 2026 Sprint 7", end = Instant.parse("2027-01-01T10:00:00Z"))
    private val active = listOf(zirSprint, mission)
    private fun t(key: String, s: SprintInfo?) = Issue(key, "", s?.name, sprintId = s?.id)
    private val rpc = (1..6).map { t("RPC-$it", mission) }
    private val zir = t("ZIR-5573", zirSprint)
    private val picked = Team("RPC", true)
    private val auto = Team("RPC", false)
    private fun others(l: List<Issue>, p: String?, s: SprintInfo?) = markOtherTeams(l, p, s).filter { it.otherTeam }.map { it.key }

    @Test fun otherTeamsSprintIsNotUsedEvenWhenItEndsSooner() {
        val l = listOf(zir) + rpc
        assertEquals(mission, teamSprint(l, active, "RPC"))
        assertEquals(listOf("ZIR-5573"), others(l, "RPC", mission))
    }

    @Test fun severalProjectsAsk() {
        assertEquals(null to listOf("RPC", "ZIR"), resolveTeam(listOf(zir) + rpc, null))
        assertEquals(auto to listOf("RPC", "ZIR"), resolveTeam(listOf(zir), auto))
        assertEquals(emptyList<String>(), others(listOf(zir) + rpc, null, null))
    }

    @Test fun pickedTeamStaysWhenMostTicketsAreFromAnotherTeam() {
        val l = (1..10).map { t("ZIR-$it", zirSprint) } + rpc[0]
        assertEquals(picked to emptyList<String>(), resolveTeam(l, picked))
        assertEquals(mission, teamSprint(l, active, "RPC"))
        assertEquals(10, others(l, "RPC", mission).size)
    }

    @Test fun betweenSprintsThereIsNoSprint() {
        assertEquals(picked to emptyList<String>(), resolveTeam(listOf(zir), picked))
        assertNull(teamSprint(listOf(zir), listOf(zirSprint), "RPC"))
        assertEquals(listOf("ZIR-5573"), others(listOf(zir), "RPC", null))
    }

    @Test fun oneProjectIsUsedWithoutAsking() {
        assertEquals(auto to emptyList<String>(), resolveTeam(rpc, null))
        assertEquals(emptyList<String>(), others(rpc, "RPC", mission))
        assertEquals(emptyList<String>(), others(rpc + t("WEB-1", mission), "RPC", mission))
    }
}
