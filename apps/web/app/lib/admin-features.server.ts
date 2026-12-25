// What /admin/features lists beside the readers' features: Foxing's own tools and the work it does on its own.
// A new admin page, door, or cron job adds its line here.

export const ADMIN_GROUPS = [
  {
    title: "Admin tools",
    items: [
      "Overview with recent signups and the audit log",
      "Book of the Month, celebrity picks, the catalog, and announcements",
      "Readers and clubs, with operator controls",
      "Reports queue and child safety records",
      "Broadcast notifications",
      "Admin access for Claude, plus Capsid's operator door",
      "Carrel publishes the Journal and sends writers' chapters",
    ],
  },
  {
    title: "Safety",
    items: [
      "Word filter and an AI check that holds doubtful writing for a person",
      "Admins are told when a report or a held piece is waiting",
      "Rate limits",
    ],
  },
  {
    title: "Runs on its own",
    items: [
      "Push notifications, daily messages, and meeting reminders",
      "The waiting list: the next reader is seated when a place opens",
      "Polls close when they are due",
      "Payment checks against Stripe and leader payouts",
      "Clean-up of uploads, video rooms, withdrawn releases, old records, and old sign-in and 404 records",
      "Book club picks, the AI reading-help cache, and its fact check",
      "The sitemap's page dates",
      "Carrel's upkeep: failed hooks and the 30-day trash",
      "Nightly backups of the database, media, covers, and readers' files",
    ],
  },
];
