import skill from "../../../../integrations/grok-bot/skill.md?raw";

/** The Grok bot's instructions. Readers' copies fetch them from here on "Update yourself". */
export function loader() {
  return new Response(skill, {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=300",
      "X-Robots-Tag": "noindex",
    },
  });
}
