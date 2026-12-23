// What /admin/features lists beside the readers' features: Foxing's own tools and the work it does on its own.
// A new admin page, door, or cron job adds its line here.

export const ADMIN_GROUPS = [
  {
    title: "Admin tools",
    items: [
      "Overview with recent signups and admin actions",
      "Analytics and the audit log",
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
      "Push notifications",
      "Payment checks against Stripe and leader payouts",
      "Clean-up of uploads, video rooms, withdrawn releases, and old records",
      "Book club picks and the AI reading-help cache",
      "Nightly backups of the database, media, covers, and readers' files",
    ],
  },
];
