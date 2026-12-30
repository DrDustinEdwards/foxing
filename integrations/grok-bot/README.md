# Foxing's Grok Bot

A Grok Bot template: finish one classic, one reading a day. It needs no connector, key, or account, because it reads Foxing's public API and links to the reader.

- `profile.md`: the name, label, description, and first instruction.
- `skill.md`: what the Bot does. The template carries a copy, so a change here reaches people only when the template is updated.
- `routine.md`: the daily reading.

Its links carry `?via=grok-bot`, which is written on the accounts they make (`apps/web/app/lib/signup-source.ts`). `/admin/users` shows it for each reader.

## Publishing

1. In Grok Bot, press **+**, name the Bot **Finish a Classic**, and send it the first instruction from `profile.md`, then `skill.md`, and ask it to save that as a skill.
2. Try it as a new reader. Check that the link opens the chapter and that it says nothing about later chapters.
3. Reset the conversation so no trial reading is in its memory.
4. **Share**, **Create a copy**, read what is included, then **Publish**.
