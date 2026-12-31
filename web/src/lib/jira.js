import { addDays, fmt, fromIso, jiraStarted, parseStarted } from './time.js'
import { buildBurndown, hoursView, isWork, pickSprint, pointsView } from './burndown.js'
import { TRACKING_FIELDS, trackingOf } from './progress.js'
import { attemptOf, findSent, outcomeUnknown, sameEntry } from './sent.js'

export class JiraError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

/** One refresh at a time, shared by every request that hit an expired token. */
let refreshing = null
function refreshSession() {
  refreshing ||= fetch('/api/auth/session', { method: 'POST', headers: { 'x-stint': '1' } })
    .then((r) => r.ok)
    .catch(() => false)
    .finally(() => setTimeout(() => (refreshing = null), 0))
  return refreshing
}

/**
 * Jira Cloud REST v3 client that talks through the same-origin relay (/api/jira).
 * mode 'oauth': Atlassian sign-in; the relay reads the token from an HttpOnly cookie, so this page
 * never sees it. Otherwise: legacy email + API token (Basic auth).
 * onSignedOut runs when the Atlassian session can't be refreshed any more.
 */
export function createJira({ site, email, token, mode }, { onSignedOut } = {}) {
  const oauth = mode === 'oauth'
  const headers = oauth
    ? { 'x-stint-auth': 'oauth', 'content-type': 'application/json' }
    : {
        authorization: 'Basic ' + btoa(unescape(encodeURIComponent(`${email}:${token}`))),
        'x-jira-site': site,
        'content-type': 'application/json',
      }
  let sprintField
  /** Ids of worklogs this client created, so they are never mistaken for a lost one. */
  const created = new Set()

  async function send(method, path, body, opts) {
    try {
      return await fetch(`/api/jira/${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined, ...opts })
    } catch {
      throw new JiraError(0, OFFLINE)
    }
  }

  async function request(method, path, body, opts) {
    let res = await send(method, path, body, opts)
    let text = await res.text()
    if (oauth && res.status === 401) {
      if (errorCode(text) === 'expired' && (await refreshSession())) {
        res = await send(method, path, body, opts)
        text = await res.text()
      }
      if (res.status === 401) {
        onSignedOut?.()
        throw new JiraError(401, SIGNED_OUT)
      }
    }
    if (!res.ok) throw new JiraError(res.status, oauth && res.status === 403 ? NO_ACCESS : errorMessage(res.status, text))
    return text ? JSON.parse(text) : null
  }

  async function search(jql, fields = ['summary'], limit = 100) {
    const out = []
    let next
    do {
      const res = await request('POST', 'rest/api/3/search/jql', {
        jql,
        fields,
        maxResults: Math.min(100, limit - out.length),
        ...(next ? { nextPageToken: next } : {}),
      })
      out.push(...(res.issues || []))
      next = !res.isLast && res.nextPageToken ? res.nextPageToken : undefined
    } while (next && out.length < limit)
    return out
  }

  /** The user's worklogs on [key] that start within the minute around [date] [start]. */
  async function worklogsAt(key, date, start, accountId) {
    const t = Date.parse(jiraStarted(date, start).replace(/(\d\d)$/, ':$1'))
    const res = await request('GET', `rest/api/3/issue/${key}/worklog?startedAfter=${t - 60000}&startedBefore=${t + 60000}&maxResults=5000`)
    return (res.worklogs || [])
      .filter((w) => w.author?.accountId === accountId)
      .map((w) => {
        const at = parseStarted(w.started)
        return { id: w.id, date: at.date, start: at.time, seconds: w.timeSpentSeconds, comment: adfText(w.comment), created: w.created }
      })
  }

  const toIssue = (o, sprint) => ({ key: o.key, summary: o.fields?.summary || '', ...(sprint ? { sprint } : {}) })

  async function findSprintField() {
    if (sprintField !== undefined) return sprintField
    try {
      const fields = await request('GET', 'rest/api/3/field')
      sprintField = fields.find((f) => f.schema?.custom === 'com.pyxis.greenhopper.jira:gh-sprint')?.id || null
    } catch {
      sprintField = null
    }
    return sprintField
  }

  const isPoints = (f) => f.schema?.custom === 'com.pyxis.greenhopper.jira:jsw-story-points' || /^story points?( estimate)?$/i.test(f.name || '')
  let pointsFields
  async function findPointsFields() {
    pointsFields ??= (await request('GET', 'rest/api/3/field')).filter(isPoints).map((f) => f.id)
    return pointsFields
  }

  return {
    /** Unfinished tickets to estimate: the open or the upcoming sprints of [projects], in board order. */
    async pokerIssues(scope, projects) {
      const fields = await findPointsFields().catch(() => [])
      const where = projects.length ? `project in (${projects.map((p) => `"${p}"`).join(',')}) AND ` : ''
      const issues = await search(
        `${where}sprint in ${scope === 'next' ? 'futureSprints()' : 'openSprints()'} AND statusCategory != Done AND issuetype not in subTaskIssueTypes() ORDER BY Rank ASC`,
        ['summary', ...fields],
        60,
      )
      return issues.map((o) => ({ ...toIssue(o), points: fields.map((f) => o.fields?.[f]).find((v) => typeof v === 'number') ?? null }))
    },

    /** Writes the story points field that this ticket's own edit screen offers. */
    async savePoints(key, value) {
      const meta = await request('GET', `rest/api/3/issue/${key}/editmeta`)
      const fields = Object.entries(meta.fields || {}).filter(([, f]) => isPoints(f))
      const hit = fields.find(([, f]) => /^story points$/i.test(f.name)) || fields[0]
      if (!hit) throw new JiraError(400, `${key} has no story points field you can edit.`)
      await request('PUT', `rest/api/3/issue/${key}`, { fields: { [hit[0]]: value } })
    },

    async myself() {
      const me = await request('GET', 'rest/api/3/myself')
      return { accountId: me.accountId, displayName: me.displayName, email: me.emailAddress || '' }
    },

    async sprintIssues() {
      const field = await findSprintField()
      const issues = await search(
        'sprint in openSprints() AND assignee = currentUser() ORDER BY updated DESC',
        ['summary', ...TRACKING_FIELDS, ...(field ? [field] : [])],
      )
      return issues.map((o) => {
        const sprints = field ? o.fields?.[field] : null
        const active = Array.isArray(sprints) ? sprints.filter((s) => s.state === 'active').pop() : null
        return {
          ...toIssue(o, active?.name),
          ...(active ? { sprintInfo: { id: active.id, name: active.name, start: active.startDate || null, end: active.endDate || null } } : {}),
          status: o.fields?.status?.name || '',
          statusCategory: o.fields?.status?.statusCategory?.key || '',
          tracking: trackingOf(o.fields),
        }
      })
    },

    /** Burndown { name, views } of the sprint called [name], or of [project]'s last closed sprint; null when there's nothing to draw. */
    async burndown(project, name) {
      const field = await findSprintField()
      if (!field) return null
      const quote = (t) => `"${t.replace(/(["\\])/g, '\\$1')}"`
      const sprintsOf = (issues) => issues.map((o) => ({ key: o.key, sprints: Array.isArray(o.fields?.[field]) ? o.fields[field] : [] }))
      const jql = name ? `sprint = ${quote(name)}` : `project = ${quote(project)} AND sprint in closedSprints() ORDER BY updated DESC`
      const sprint = pickSprint(sprintsOf(await search(jql, [field], 100)), project, name)
      if (!sprint) return null
      const [pointFields, statuses] = await Promise.all([findPointsFields().catch(() => []), request('GET', 'rest/api/3/status').catch(() => [])])
      const issues = await search(`sprint = ${sprint.id}`, ['summary', 'status', 'created', 'timeoriginalestimate', 'statuscategorychangedate', 'worklog', ...pointFields], 400)
      // A site can have two story point fields; the one this sprint really uses counts.
      const used = (id) => issues.filter((o) => typeof o.fields?.[id] === 'number').length
      const pointField = [...pointFields].sort((a, b) => used(b) - used(a))[0]
      const doneIds = new Set(statuses.filter((s) => s.statusCategory?.key === 'done').map((s) => String(s.id)))
      const ms = (t) => Date.parse(t.replace(/([+-]\d\d)(\d\d)$/, '$1:$2'))
      /** What each change to a ticket's points, status or sprint replaced. */
      const historyOf = async (key) => {
        const out = []
        for (let startAt = 0, page; !page || (!page.isLast && page.values.length); startAt += page.values.length) {
          page = await request('GET', `rest/api/3/issue/${key}/changelog?startAt=${startAt}&maxResults=100`)
          for (const { created, items } of page.values) {
            for (const i of items) {
              if (i.fieldId === pointField) out.push({ at: ms(created), field: 'points', from: parseFloat(i.fromString) || 0 })
              else if (i.fieldId === 'status') out.push({ at: ms(created), field: 'done', from: doneIds.has(String(i.from)) })
              else if (i.fieldId === field) out.push({ at: ms(created), field: 'inSprint', from: (i.from || '').split(/,\s*/).includes(String(sprint.id)) })
            }
          }
        }
        return out
      }
      const pointed = []
      const tickets = []
      const queue = [...issues]
      const worker = async () => {
        while (queue.length) {
          const { key, fields: f = {} } = queue.shift()
          // Search returns a ticket's first 20 worklogs; the rest need their own request.
          let logs = f.worklog?.worklogs
          if (!logs || f.worklog.total > logs.length) logs = (await request('GET', `rest/api/3/issue/${key}/worklog?maxResults=5000`)).worklogs || []
          const isDone = f.status?.statusCategory?.key === 'done'
          if (f[pointField] > 0 && isWork(f)) pointed.push({ points: f[pointField], done: isDone, created: ms(f.created), history: await historyOf(key) })
          tickets.push({
            summary: f.summary || '',
            estimate: f.timeoriginalestimate || 0,
            logs: logs.map((w) => ({ date: parseStarted(w.started).date, seconds: w.timeSpentSeconds })),
            doneAt: isDone ? f.statuscategorychangedate?.replace(/([+-]\d\d)(\d\d)$/, '$1:$2') || null : null,
          })
        }
      }
      await Promise.all(Array.from({ length: 6 }, worker))
      const info = { name: sprint.name, start: sprint.startDate, end: sprint.endDate, closed: sprint.completeDate }
      const hours = buildBurndown(info, tickets)
      const views = [pointsView(info, pointed, tickets.filter(isWork).length), hours && hoursView(hours)].filter(Boolean)
      return views.length ? { name: sprint.name, views } : null
    },

    /** The sprint's shared "Time off" ticket; falls back to the newest open one. */
    async timeOff(projects) {
      const scope = projects.length ? `project in (${projects.join(',')}) AND ` : ''
      const match = '(summary ~ "\\"time off\\"" OR summary ~ "timeoff")'
      for (const jql of [
        `${scope}sprint in openSprints() AND ${match} ORDER BY created DESC`,
        `${scope}${match} AND statusCategory != Done ORDER BY created DESC`,
      ]) {
        try {
          const r = await search(jql, ['summary'], 1)
          if (r.length) return toIssue(r[0])
        } catch {
          /* try next */
        }
      }
      return null
    },

    /** The user's worklogs between two dates (inclusive), in local time. */
    async worklogs(accountId, from, to) {
      const issues = await search(
        `worklogAuthor = currentUser() AND worklogDate >= "${from}" AND worklogDate <= "${to}"`,
        ['summary'],
        300,
      )
      const after = fromIso(addDays(from, -1)).getTime()
      const before = fromIso(addDays(to, 2)).getTime()
      const out = []
      const queue = [...issues]
      const worker = async () => {
        while (queue.length) {
          const issue = queue.shift()
          const res = await request(
            'GET',
            `rest/api/3/issue/${issue.key}/worklog?startedAfter=${after}&startedBefore=${before}&maxResults=5000`,
          )
          for (const w of res.worklogs || []) {
            if (w.author?.accountId !== accountId) continue
            const { date, time } = parseStarted(w.started)
            if (date < from || date > to) continue
            out.push({
              id: w.id,
              key: issue.key,
              summary: issue.fields?.summary || '',
              date,
              start: time,
              seconds: w.timeSpentSeconds,
              comment: adfText(w.comment).replace(/\s+/g, ' ').trim(),
            })
          }
        }
      }
      await Promise.all(Array.from({ length: 6 }, worker))
      return out
    },

    /** Details for the ticket preview; description stays as Jira rich text (ADF). */
    async issueDetails(key) {
        const o = await request(
          'GET',
          `rest/api/3/issue/${key}?fields=summary,description,priority,issuetype,assignee,reporter,labels,${TRACKING_FIELDS.join(',')}`,
        )
        const f = o.fields || {}
        return {
          key: o.key,
          summary: f.summary || '',
          type: f.issuetype?.name || '',
          status: f.status?.name || '',
          statusCategory: f.status?.statusCategory?.key || '',
          priority: f.priority?.name || null,
          assignee: f.assignee?.displayName || null,
          reporter: f.reporter?.displayName || null,
          labels: f.labels || [],
          tracking: trackingOf(f),
          description: f.description || null,
          url: `https://${site}/browse/${o.key}`,
        }
    },

    async searchAll(query) {
      const q = query.trim()
      const out = []
      if (/^[A-Za-z][A-Za-z0-9]+-\d+$/.test(q)) {
        try {
          out.push(toIssue(await request('GET', `rest/api/3/issue/${q.toUpperCase()}?fields=summary`)))
        } catch {
          /* not found */
        }
      }
      try {
        const res = await request(
          'GET',
          `rest/api/3/issue/picker?query=${encodeURIComponent(q)}&showSubTasks=true&showSubTaskParent=true`,
        )
        for (const s of res.sections || []) for (const i of s.issues || []) out.push({ key: i.key, summary: i.summaryText })
      } catch {
        /* ignore */
      }
      const seen = new Set()
      return out.filter((i) => !seen.has(i.key) && seen.add(i.key))
    },

    /**
     * Refuses tickets that are still To Do (checked live, so stale drafts can't slip through).
     * If an earlier try ended without an answer (d.attempt), looks for its worklog first and doesn't
     * send it again. onAttempt(attempt | null) lets the caller save that state with the draft.
     */
    async addWorklog(d, { allowTodo = false, accountId, known = [], onAttempt } = {}) {
      if (d.attempt) {
        const a = d.attempt
        const logs = await worklogsAt(a.key, a.date, a.start, accountId).catch((e) => {
          if (e.status === 404) return [] // the ticket is gone, so there is nothing to find
          throw e
        })
        const hit = findSent(a, logs)
        if (hit) created.add(hit.id)
        if (hit && sameEntry(a, d)) return
        onAttempt?.(null)
        if (hit) throw new JiraError(409, `Jira already saved ${fmt(a.seconds)} on ${a.key} from your last try. Retry to log this one as well, or remove it.`)
      }
      if (!allowTodo) {
        const o = await request('GET', `rest/api/3/issue/${d.issue.key}?fields=status`)
        const st = o.fields?.status
        if (st?.statusCategory?.key === 'new') throw new JiraError(409, todoBlocked(d.issue.key, st.name))
      }
      const body = { timeSpentSeconds: d.seconds, started: jiraStarted(d.date, d.start) }
      if (d.comment?.trim()) body.comment = adf(d.comment)
      onAttempt?.(attemptOf(d, [...new Set([...known, ...created])]))
      try {
        const w = await request('POST', `rest/api/3/issue/${d.issue.key}/worklog`, body)
        if (w?.id) created.add(w.id)
      } catch (e) {
        if (!outcomeUnknown(e)) onAttempt?.(null) // Jira answered no: nothing was saved
        throw e
      }
    },

    /** keepalive: the browser finishes the request even if the tab is closed. */
    async deleteWorklog(key, id) {
      await request('DELETE', `rest/api/3/issue/${key}/worklog/${id}`, undefined, { keepalive: true })
    },

    /** Moves a ticket to the first transition that lands in an "In Progress" category status. */
    async startProgress(key) {
      const res = await request('GET', `rest/api/3/issue/${key}/transitions`)
      const list = res.transitions || []
      const t =
        list.find((x) => x.to?.statusCategory?.key === 'indeterminate' && /in progress/i.test(x.to?.name || x.name)) ||
        list.find((x) => x.to?.statusCategory?.key === 'indeterminate')
      if (!t) throw new JiraError(400, "This ticket's workflow has no In Progress step you can move it to.")
      await request('POST', `rest/api/3/issue/${key}/transitions`, { transition: { id: t.id } })
      return { status: t.to?.name || 'In Progress', statusCategory: 'indeterminate' }
    },
  }
}

export const todoBlocked = (key, status = 'To Do') =>
  `${key} is still ${status || 'To Do'}. Move it to In Progress before logging time.`
export const OFFLINE = "You're offline. Check your connection and retry."
export const BAD_KEY = 'Jira rejected your API key. Reconnect in Settings.'
export const SIGNED_OUT = 'Your Atlassian sign-in expired. Sign in again.'
export const NO_ACCESS = "Jira didn't allow that for your account."
export const NOT_FOUND = "That ticket no longer exists or you can't see it."

function errorCode(text) {
  try {
    return JSON.parse(text).error || null
  } catch {
    return null
  }
}

/** Turns a Jira HTTP failure into a sentence a person can act on. */
function errorMessage(status, text) {
  if (status === 401 || status === 403) return BAD_KEY
  if (status === 404) return NOT_FOUND
  try {
    const o = JSON.parse(text)
    const msgs = [...(o.errorMessages || []), ...Object.values(o.errors || {})].filter(Boolean)
    if (msgs.length) return msgs.join(' ')
  } catch {
    /* not json */
  }
  if (status === 429) return 'Jira is busy right now. Wait a moment and retry.'
  if (status >= 500) return `Jira had a problem on its side (${status}). Retry in a moment.`
  return `Jira returned an error (${status}).`
}

/** Friendly text for any error thrown while talking to Jira. */
export function friendlyError(e) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return OFFLINE
  if (e instanceof JiraError) return e.message
  if (e instanceof TypeError || /network|failed to fetch|load failed/i.test(e?.message || '')) return OFFLINE
  return e?.message || 'Something went wrong. Retry in a moment.'
}

const adf = (text) => ({
  type: 'doc',
  version: 1,
  content: text
    .trim()
    .split('\n')
    .map((line) => ({ type: 'paragraph', content: line.trim() ? [{ type: 'text', text: line }] : [] })),
})

function adfText(node) {
  if (!node) return ''
  if (typeof node === 'string') return node
  if (Array.isArray(node)) return node.map(adfText).join(' ')
  if (node.type === 'text') return node.text || ''
  return adfText(node.content)
}
