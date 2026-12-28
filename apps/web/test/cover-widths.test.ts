import { expect, it } from "vitest";
import { coverAttributes } from "~/lib/images";

it("offers every cover at three widths in all", () => {
  const widths = (["cover", "coverThumb"] as const).flatMap((use) =>
    [
      ...(coverAttributes("https://covers.foxing.app/a.jpg", { use }).srcset ?? "").matchAll(
        / (\d+)w/g,
      ),
    ].map((m) => Number(m[1])),
  );
  expect([...new Set(widths)].sort((a, b) => a - b)).toEqual([130, 260, 480]);
});
