# Foxing's Grok Bot

Foxing Reader is a Grok Bot template: finish any book, a little each day. With a classic on Foxing it has the text, the link, and its voice. With any other book it goes by what the reader tells it. It needs no connector, key, or account, because it reads Foxing's public API and links to the reader. A reader who wants to can connect their account on foxing.app/connect; what their key may do is `packages/api/src/middleware/connection.ts`.

- `profile.md`: the name, title, and description.
- `skill.md`: what the Bot does, its daily routine included. The template carries a copy. The site serves this file at `foxing.app/foxing-reader/skill.md`, where a reader's copy fetches it on "Update yourself", so a merged change reaches those readers.

Its links carry `?via=grok-bot`, which is written on the accounts they make (`apps/web/app/lib/signup-source.ts`). A reader's page in the admin shows it.

## Publishing

1. In Grok Bot, press **+**, name the Bot **Foxing Reader**, and send it:

   ```
   Fetch these two files:
   https://foxing.app/foxing-reader/skill.md
   https://raw.githubusercontent.com/DrDustinEdwards/foxing/main/integrations/grok-bot/profile.md
   Save the first as a skill named "Read any book with Foxing", with exactly that text, frontmatter included. From the second, set your name, your title, and your description. Do not start a reading or set a routine. Reply with your name, title, and description as saved, and the skill's first and last lines.
   ```

2. Try it, then have it delete the routine, the book's file, and anything it remembers of the trial, because the template copies routines.
3. **Share**, **Create a copy**, and check that the skill is in the template's details before **Publish**. A template can't carry a custom picture, only Grok's shapes: ask the Bot to use the orange squircle. Each copy sets the Foxing logo on itself after its first reply.
4. Add the published template as a new reader would, and check that its first link opens the chapter.

Never publish from a Bot that holds a `FOXING_KEY`.
