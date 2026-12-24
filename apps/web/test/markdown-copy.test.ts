// The Markdown copy of a legal page (workers/app.ts), made from the real page.
import { createExecutionContext, env, waitOnExecutionContext } from "cloudflare:test";
import { expect, it } from "vitest";
import worker from "../workers/app";

async function terms(path: string, accept: string) {
  const ctx = createExecutionContext();
  const request = new Request(`https://foxing.test${path}`, { headers: { Accept: accept } });
  const response = await worker.fetch(request, env as unknown as Env, ctx);
  const text = await response.text();
  await waitOnExecutionContext(ctx);
  return text;
}

it("numbers a legal page's headings once", async () => {
  for (const [path, accept] of [
    ["/terms.md", "*/*"],
    ["/terms", "text/markdown"],
  ]) {
    const copy = await terms(path, accept);
    expect(copy).toMatch(/^## 1\\?\. The short version$/m);
    expect(copy).toMatch(/^- A seat paid for once/m);
    expect(copy).not.toMatch(/^\s*\d+\. ##/m);
  }
  expect(await terms("/terms", "text/html,*/*")).toContain('<ol class="cap-legal-sections">');
});
