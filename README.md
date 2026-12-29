# Stint

A Material You Android companion app for logging Jira Cloud time, built for people who log two or three days at once.

Pick the days, tap time onto your sprint tickets and meetings, and send everything to Jira with one **Log all**.

## Features

- **Several days at once.** Select any days from the last four weeks. Each day shows an animated 8-hour ring with time remaining (or how far over you are; going past 8h is allowed).
- **Add time in one screen.** Every ticket assigned to you in the active sprint is listed with inline chips: **Custom** and presets from **15m** to **4h**, plus **Fill day**. A pinned header shows how much of the day is left while you scroll. You can copy a day's tickets to the other selected days.
- **Any ticket.** Search all of Jira by key or text to log against tickets outside your sprint.
- **Meetings as suggestions.** Meetings are read from the phone's calendar (Google Calendar syncs there), so there's no Google sign-in. Tap a meeting, choose its ticket, and optionally adjust the duration or add a description. Your last choice for each meeting is shown first.
- **Leave.** The app finds your sprint's shared "Time off" ticket automatically. Log a full day, half day or custom time, with an optional reason, for one day or all selected days.
- **Calendar strip.** Weekends and leave days have their own colours.
- **Daily reminder.** A notification at a time you choose, optionally on weekdays only, with 30 rotating messages.
- **Ticket progress.** Every sprint ticket shows its status, time left and a progress bar. The preview shows logged vs estimate and warns when a ticket is over-logged, still To Do, or about to go over.
- **In-app updates.** Stint checks GitHub Releases, downloads the new APK and opens the installer, then shows what's new once.
- **Review before sending.** Pending entries can be edited or deleted. Failed entries stay in the list with the reason.
- **Smooth animations throughout:** press feedback, rolling numbers, staggered entrances, and confetti when everything is logged.

## Web app (laptop)

`web/` is the same app for the browser, redesigned for a big screen:

- **Timesheet grid.** Tickets are rows and your selected days are columns. Click a cell or just type a time (`1.5`, `1h 30m`, `45`). Arrow keys move between cells, <kbd>Del</kbd> clears a cell, and <kbd>Ctrl</kbd>+<kbd>Enter</kbd> logs everything.
- **Month calendar.** Each day shows its hours, with weekends and leave in their own colours. Click to toggle a day, shift-click to select a range.
- **Meetings above each day** from your Google Calendar's secret iCal link (or an Outlook ICS link). No Google sign-in is needed.
- **Review panel** with **Log all**, leave in one click, Jira-wide search, browser reminders and a demo mode (`/?demo`).

### Sprint poker

Planning poker at `/poker` (or press <kbd>P</kbd> on the timesheet). The host opens a room, adds tickets from the current or upcoming sprints (or types them), and shares the link. Teammates join with a name; they don't need Stint or a Jira account. Cards stay hidden on the server until someone reveals them (anyone once everyone has voted, the host at any time) and a shared countdown ends. The result is the most voted card; the host can switch the room to the average. People who haven't voted can be reminded with a button, and are reminded automatically 30 seconds after the first vote (the host can turn that off). The host can save the agreed number to the ticket's story points field in Jira. Try it alone with simulated teammates at `/poker?demo`.

Rooms need a small Redis store, because Vercel's functions don't share memory:

1. In the Vercel project, open **Storage** and add **Upstash for Redis**. It sets `KV_REST_API_URL` and `KV_REST_API_TOKEN` (with or without a prefix; `UPSTASH_REDIS_REST_URL` / `_TOKEN` also work).
2. Redeploy.

Without it, `/poker` says it isn't set up and the rest of Stint works as before. `npm run serve` keeps rooms in memory. A room holds the players' names, votes, and ticket keys and titles, and deletes itself 24 hours after it was last used. Jira credentials never go there. The rules live in `web/api/_lib/poker.js`.

### What's new (release notes)

After each update, people see a **What's new** sheet the first time they open the web app. It's also under *Settings → About → What's new*. To ship notes with a release:

1. Bump `version` in `web/package.json`.
2. Add an entry with the same version at the top of `web/src/lib/changelog.js`: a title plus a few short items, each with an icon.

People who skipped several releases see up to three of them. Brand-new users don't get release notes on their first visit.

### Atlassian sign-in (no API tokens)

When the server has OAuth credentials, the web app shows **Sign in with Atlassian** instead of asking for an API token. People approve Stint on Atlassian's own consent screen and can revoke it under *Atlassian account → Connected apps*. The client secret stays on the server, and the session (access + refresh token) lives only in an encrypted, HttpOnly cookie: the page never sees a token and nothing is stored server-side.

1. In the [Atlassian developer console](https://developer.atlassian.com/console/myapps/) create an **OAuth 2.0 integration**.
2. **Permissions → Jira API**, add the classic scopes `read:jira-work`, `write:jira-work` and `read:jira-user`.
3. **Authorization → OAuth 2.0 (3LO)**, set the callback URL to `http://localhost:4173/api/auth/callback` (add your deployed `https://<domain>/api/auth/callback` later).
4. Put the values in `web/.env.local` (git-ignored), or in the Vercel project's environment variables:

   ```sh
   ATLASSIAN_CLIENT_ID=...
   ATLASSIAN_CLIENT_SECRET=...
   SESSION_SECRET=...   # any long random string, e.g. `openssl rand -hex 32`
   ```

5. `npm run serve` and open <http://localhost:4173>.

While the app is still private to its owner in the developer console, only that Atlassian account can sign in. To let colleagues in, set **Distribution** to *Sharing* and have your Atlassian org admin approve it. Without these variables the app falls back to the old email + API token form.

The browser can't call Jira directly, so two tiny Vercel Functions relay requests: `api/jira` reaches only `*.atlassian.net/rest/api/3/*`, and `api/ics` reaches only Google and Outlook calendar feeds. Neither stores anything. Sprint poker rooms are the one exception: see above.

```sh
cd web
npm install
npm run serve            # local preview with the relay at http://localhost:4173
npx vercel --prod        # deploy (after `npx vercel login`)
```

## Setup

1. Install the APK from [Releases](../../releases).
2. Create an API token at <https://id.atlassian.com/manage-profile/security/api-tokens>.
3. Open Stint and enter your Jira site (e.g. `your-team.atlassian.net`), your Atlassian email, and the API token.
4. Allow calendar access to see meetings. If none show up, turn on **Calendar sync** for your work Google account in Android settings.

## Privacy

- The API token is encrypted on the device with an Android Keystore key.
- The app talks only to your Jira site. Calendar events are read on the device and never uploaded; only the worklogs you submit go to Jira.

## Build

Requirements: JDK 17+ and the Android SDK (compileSdk 36).

```sh
./gradlew assembleRelease
```

Release builds are signed with the key described by the properties file at `$TIMELOG_SIGNING` (default `~/.android-keys/timelog.properties`, containing `storeFile`, `storePassword`, `keyAlias` and `keyPassword`). Without one, the local debug key is used. In-app updates only install over the previous version when every release is signed with the same key, so back the key up.

Tech: Kotlin, Jetpack Compose, Material 3 (dynamic color), Jira Cloud REST API v3, Android CalendarContract, AlarmManager. Minimum Android 12.

---

Built by Vignesh Kodiswaran.
