package io.github.vigneshvicky2.timelog.data

import java.time.Instant

// Which of the user's open-sprint tickets belong to their own team. A ticket another team assigns
// to them sits in that team's sprint, which must not become "the sprint". Same rules as web/src/lib/team.js.

/** The user's team: its project key, and whether the user [picked] it themselves. */
data class Team(val key: String, val picked: Boolean)

val Issue.project: String get() = key.substringBefore('-')

/**
 * The user's team from their sprint tickets and the [saved] one, with the projects to ask about.
 * How many tickets a project has says nothing about whose team it is, so when more than one project
 * is involved the user is asked. Once picked, only the user changes it.
 */
fun resolveTeam(issues: List<Issue>, saved: Team?): Pair<Team?, List<String>> {
    if (saved?.picked == true) return saved to emptyList()
    val projects = (listOfNotNull(saved?.key) + issues.map { it.project }).distinct().sorted()
    if (projects.size > 1) return saved to projects
    return projects.firstOrNull()?.let { Team(it, false) } to emptyList()
}

/** The one of the [active] sprints holding most of [project]'s tickets (the one ending soonest on a tie), or null. */
fun teamSprint(issues: List<Issue>, active: List<SprintInfo>, project: String): SprintInfo? {
    val count = issues.filter { it.project == project }.groupingBy { it.sprintId }.eachCount()
    return active.filter { it.id in count }
        .sortedWith(compareByDescending<SprintInfo> { count[it.id] ?: 0 }.thenBy { it.end ?: Instant.MAX })
        .firstOrNull()
}

/** Flags tickets that are neither in [project] nor in the team's [sprint]; none while the team is unknown. */
fun markOtherTeams(issues: List<Issue>, project: String?, sprint: SprintInfo?): List<Issue> =
    issues.map { it.copy(otherTeam = project != null && it.project != project && it.sprintId != sprint?.id) }
