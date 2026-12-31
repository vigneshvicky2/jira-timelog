package io.github.vigneshvicky2.timelog.update

/** Notes shown once after the app updates to a version. Newest first; keep in sync with GitHub releases. */
data class ChangelogEntry(val version: String, val title: String, val items: List<String>)

val CHANGELOG = listOf(
    ChangelogEntry(
        "1.6.2", "Your sprint stays yours",
        listOf(
            "A ticket from another team no longer switches Stint to that team's sprint.",
            "Tickets from other teams get their own section, so you can still log time on them.",
            "If you have tickets from several teams, Stint asks once which is yours. You can change it in Settings.",
        ),
    ),
    ChangelogEntry(
        "1.6.1", "Safer logging",
        listOf(
            "No double entries: if the connection drops while logging, Retry first checks whether Jira already saved the entry.",
            "Time can't go on tickets that are still To Do. Move them to In Progress first.",
            "Tickets on the same day now follow each other from 10:00 instead of all starting then. Times you pick yourself stay put.",
        ),
    ),
    ChangelogEntry(
        "1.6.0", "Sign in with Atlassian",
        listOf(
            "New: sign in on Atlassian's own page. No API key to create or paste.",
            "Already connected with an API key? Nothing changes. Stint keeps working as before.",
            "Settings shows how you're signed in.",
        ),
    ),
    ChangelogEntry(
        "1.5.4", "Update alerts",
        listOf(
            "Stint now checks for updates in the background and sends a notification when a new version is out.",
            "Tap the notification to see what's new, or Update now to download it straight away.",
        ),
    ),
    ChangelogEntry(
        "1.5.3", "Current sprint only",
        listOf(
            "Meetings now suggest only tickets in the current sprint. Last sprint's ticket is swapped for this sprint's ticket with the same name, or left out.",
            "Meetings set to log automatically go to the current sprint's ticket, never last sprint's.",
        ),
    ),
    ChangelogEntry(
        "1.5.2", "Right sprint count",
        listOf(
            "Sprint days left no longer counts the morning the next sprint starts, so a 2-week sprint shows 10 days, not 11.",
        ),
    ),
    ChangelogEntry(
        "1.5.1", "Sprint countdown",
        listOf(
            "Home shows your sprint with the workdays left and how far through it you are.",
            "When a new sprint starts, the old one gets crossed off and the new one is welcomed in.",
            "Entries ready to log are tidier: the start time no longer squeezes the top line.",
        ),
    ),
    ChangelogEntry(
        "1.5.0", "Faster, safer, smarter",
        listOf(
            "Opens instantly with your last data, then refreshes in the background.",
            "Pending entries are saved on your phone, so closing Stint never loses them.",
            "Deleting a Jira worklog can be undone for 5 seconds.",
            "Failed entries say what went wrong and have a Retry button.",
            "Repeat your last workday or fill the rest of a day across in-progress tickets in one tap.",
            "Meetings can be added automatically every time, and you can pin tickets outside the sprint.",
            "New home-screen widget and a Log time shortcut (long-press the app icon).",
            "The daily reminder has Log time and Snooze buttons.",
            "Gentle vibrations when you add time, fill a day, or something fails.",
        ),
    ),
    ChangelogEntry(
        "1.4.0", "A proper hello",
        listOf(
            "New launch animation: the tally logo draws itself, the slash swipes in, and Stint says hello.",
            "Tap anywhere to skip it. It stays off if you've turned off animations on your phone.",
        ),
    ),
    ChangelogEntry(
        "1.3.0", "A fresh new look",
        listOf(
            "New Stint design: charcoal and cream, bold numbers, cobalt for actions.",
            "Home shows today's ring, tickets that need attention, and your sprint with time left on each.",
            "Move a To Do ticket to In Progress right from Stint.",
            "Pending entries are tagged when they're over estimate or on a To Do ticket.",
            "Time buttons sit in a grid, so nothing gets cut off.",
        ),
    ),
    ChangelogEntry(
        "1.2.1", "Cleaner ticket cards",
        listOf(
            "Ticket progress now uses the full width of the card, so long times no longer wrap.",
            "Logged time reads as \"25h 30m of 21h 15m\" on one line.",
        ),
    ),
    ChangelogEntry(
        "1.2.0", "Stint: progress at a glance",
        listOf(
            "Timelog is now Stint, with a new tally-mark icon.",
            "Every sprint ticket shows its status, time left and a progress bar.",
            "Long-press a ticket to see logged vs estimate, remaining time and warnings when it's over-logged or still To Do.",
            "You're warned before logging time that would take a ticket past its estimate.",
            "In-app updates: new versions download and install from inside the app.",
        ),
    ),
    ChangelogEntry(
        "1.1.0", "Ticket previews",
        listOf("Long-press a ticket to preview its description."),
    ),
)
