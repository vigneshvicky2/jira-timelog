// "What's new" release notes for the web app.
//
// HOW TO SHIP AN UPDATE: bump "version" in web/package.json and add an entry at the TOP of this
// list with the same version. Everyone who opens Stint after the deploy sees the entries newer than
// the last version they saw, once. Keep each item to one short, plain sentence a user cares about.
// icon: any name from the Icon set in components/ui.jsx.

export const CHANGELOG = [
  {
    version: '1.9.0',
    date: '2026-12-31',
    title: 'A burndown with opinions',
    items: [
      { icon: 'flag', title: "Jira's burndown, animated", text: 'The sprint-end animation now draws your story points, weekends included. Switch to hours any time.' },
      { icon: 'sparkle', title: 'Honest feedback', text: 'Stint jokes about the shape of your burndown, and says how to improve the next one.' },
    ],
  },
  {
    version: '1.8.0',
    date: '2026-12-31',
    title: 'Watch the sprint burn down',
    items: [
      { icon: 'flag', title: 'Sprint burndown', text: 'When a sprint ends, its burndown draws itself before the new sprint starts.' },
      { icon: 'clock', title: 'Based on hours', text: 'It follows the time your team logs against the estimates, day by day.' },
      { icon: 'sparkle', title: 'Play it again', text: "Open Last sprint's burndown on the sprint card any time." },
    ],
  },
  {
    version: '1.7.3',
    date: '2026-12-31',
    title: 'Your sprint stays yours',
    items: [
      { icon: 'flag', title: 'Only your team\'s sprint', text: 'A ticket from another team no longer switches Stint to that team\'s sprint.' },
      { icon: 'person', title: 'Other teams', text: 'Tickets from other teams get their own section, so you can still log time on them.' },
      { icon: 'check', title: 'Which is your team?', text: 'If you have tickets from several teams, Stint asks once and remembers. You can change it in Settings.' },
    ],
  },
  {
    version: '1.7.2',
    date: '2026-12-30',
    title: 'Safer logging',
    items: [
      { icon: 'check', title: 'No double entries', text: 'If the connection drops while logging, Retry first checks whether Jira already saved the entry.' },
      { icon: 'clock', title: 'Tidy start times', text: 'Tickets on the same day now follow each other from 10:00 instead of all starting then.' },
      { icon: 'trash', title: 'Deletes that stick', text: 'Closing the tab right after deleting an entry no longer brings it back.' },
    ],
  },
  {
    version: '1.7.1',
    date: '2026-12-29',
    title: 'A livelier poker table',
    items: [
      { icon: 'sparkle', title: 'Six ways to celebrate', text: 'When everyone picks the same card, the table celebrates in a different way each time.' },
      { icon: 'cards', title: 'You decide when to reveal', text: 'Cards stay face down until someone presses Reveal cards. Once everyone has voted, anyone can.' },
      { icon: 'person', title: 'Most voted first', text: 'Results show the most voted card. The host can switch to the average.' },
    ],
  },
  {
    version: '1.7.0',
    date: '2026-12-29',
    title: 'Sprint poker',
    items: [
      { icon: 'cards', title: 'Estimate together', text: 'Open a room, share the link, and turn all the cards over at once. Teammates join with just a name.' },
      { icon: 'bolt', title: 'Straight from your sprint', text: 'Pull in tickets from this sprint or the next ones, and save the agreed points back to Jira.' },
      { icon: 'person', title: 'Hear both sides', text: 'After each reveal, Stint points out the lowest and highest votes so you know who to ask.' },
      { icon: 'bell', title: 'Vote reminders', text: 'Someone still thinking? Remind them with one tap. Stint also does it by itself after 30 seconds.' },
      { icon: 'sparkle', title: 'Tomatoes included', text: 'Click a teammate at the table to throw something at them.' },
    ],
  },
  {
    version: '1.6.0',
    date: '2026-12-21',
    title: 'Sign in with Atlassian',
    items: [
      {
        icon: 'person',
        title: 'No more API tokens',
        text: "New here? Sign in on Atlassian's own page. Already connected with an API key? Nothing changes for you.",
      },
      { icon: 'grip', title: 'Drag to reorder', text: 'Drag tickets into the order you work in. Stint remembers it.' },
      { icon: 'alert', title: 'To Do guard', text: 'Time can’t go on tickets that are still To Do. Move them to In Progress first.' },
      { icon: 'flag', title: 'Sprint countdown', text: 'See how many days are left in the sprint, and a small celebration when a new one starts.' },
      { icon: 'sparkle', title: "What's new", text: 'Updates now show up right here, once, the first time you open Stint after them.' },
    ],
  },
]

/** -1, 0 or 1, comparing dotted versions numerically (1.10.0 > 1.9.2). */
export function compareVersions(a, b) {
  const x = String(a).split('.').map(Number)
  const y = String(b).split('.').map(Number)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0)
    if (d) return d > 0 ? 1 : -1
  }
  return 0
}

/** Entries the person hasn't seen yet, newest first (at most 3, so a long gap stays readable). */
export function unseenSince(seen, current) {
  return CHANGELOG.filter(
    (e) => compareVersions(e.version, current) <= 0 && (!seen || compareVersions(e.version, seen) > 0),
  ).slice(0, seen ? 3 : 1)
}
