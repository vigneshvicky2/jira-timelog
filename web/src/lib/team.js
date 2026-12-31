// Which of the user's open-sprint tickets belong to their own team.
// A ticket another team assigns to them sits in that team's sprint, which must not become "the sprint".

export const projectOf = (key) => key.split('-')[0]

const endOf = (sprint) => (sprint.end ? Date.parse(sprint.end) : Infinity)

/**
 * Works out the user's team from their sprint tickets and the [saved] one.
 * A team is { key: project key, picked: chosen by the user }. How many tickets a project has says
 * nothing about whose team it is, so when more than one project is involved the user is asked:
 * [ask] then lists the projects to choose from. Once picked, only the user changes it.
 */
export function resolveTeam(issues, saved) {
  if (saved?.picked) return { team: saved, ask: [] }
  const projects = [...new Set([...(saved ? [saved.key] : []), ...issues.map((i) => projectOf(i.key))])].sort()
  if (projects.length > 1) return { team: saved || null, ask: projects }
  return { team: projects.length ? { key: projects[0], picked: false } : null, ask: [] }
}

/** The active sprint holding most of [project]'s tickets (the one ending soonest on a tie), or null. */
export function teamSprint(issues, project) {
  const groups = new Map()
  for (const { key, sprintInfo } of issues) {
    if (!sprintInfo || projectOf(key) !== project) continue
    const g = groups.get(sprintInfo.id) || { sprint: sprintInfo, n: 0 }
    g.n++
    groups.set(sprintInfo.id, g)
  }
  return [...groups.values()].sort((a, b) => b.n - a.n || endOf(a.sprint) - endOf(b.sprint))[0]?.sprint || null
}

/** Flags tickets that are neither in [project] nor in the team's [sprint] with otherTeam; none while the team is unknown. */
export const markOtherTeams = (issues, project, sprint) =>
  issues.map((i) => ({ ...i, otherTeam: !!project && projectOf(i.key) !== project && i.sprintInfo?.id !== sprint?.id }))
