import { describe, expect, it } from "vitest";
import { CRON_TRIGGERS } from "../app/lib/cron-jobs";

describe("the cron triggers", () => {
  it.each(Object.entries(CRON_TRIGGERS))(
    "%s fits the fifteen minutes Cloudflare gives one invocation",
    (_cron, jobs) => {
      const total = jobs.reduce((sum, job) => sum + job.timeoutMs, 0);
      // Under it, not at it: the jobs' own starts and stops take time too.
      expect(total).toBeLessThan(15 * 60_000);
    },
  );
});
