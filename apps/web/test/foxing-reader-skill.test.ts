import { expect, it } from "vitest";
import { loader } from "~/routes/foxing-reader-skill";

it("serves the bot's skill at the address the skill names for updates", async () => {
  const response = loader();
  const text = await response.text();
  expect(response.headers.get("Content-Type")).toContain("text/markdown");
  expect(text).toMatch(/^---\nname: /);
  expect(text).toContain("fetch `https://foxing.app/foxing-reader/skill.md`");
});
