import { act, createElement } from "react";
import { create } from "react-test-renderer";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useReadingProgress } from "~/components/reader/reader-writes";

vi.mock("@foxing/client", () => ({ useLogSessions: () => ({ run: async () => [] }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const at = (progression: number) => ({
  href: "c.xhtml",
  type: "application/xhtml+xml",
  locations: { progression },
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("saving the reader's place", () => {
  it("does not send an older place again after a newer one was saved", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("document", { addEventListener() {}, removeEventListener() {} });
    vi.stubGlobal("window", { addEventListener() {}, removeEventListener() {} });
    const answers: ((ok: boolean) => void)[] = [];
    const save = vi.fn(() => new Promise<boolean>((done) => answers.push(done)));
    let progress!: ReturnType<typeof useReadingProgress>;
    const Hook = () => {
      progress = useReadingProgress("b", null, save as never);
      return null;
    };
    let root!: ReturnType<typeof create>;
    await act(async () => void (root = create(createElement(Hook))));
    for (const progression of [0.1, 0.2]) {
      progress.onPlace(at(progression));
      await act(() => vi.advanceTimersByTimeAsync(2000));
    }
    // The newer save is answered first, then the older one fails.
    await act(async () => answers[1](true));
    await act(async () => answers[0](false));
    await act(async () => root.unmount());
    expect(save).toHaveBeenCalledTimes(2);
  });
});
