import {
  type ApiClient,
  createFoxingQueryClient,
  FoxingDataProvider,
  keys,
  useCreateRead,
  useDeleteRead,
  usePauseRead,
  usePublishRead,
  useSetSchedule,
} from "@foxing/client";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";

const moved = { chapters: [{ chapterId: "moved" }] };
const api = {
  post: async () => moved,
  put: async () => moved,
  delete: async () => ({ ok: true }),
} as unknown as ApiClient;

/** One render of a hook under the app's own provider: the write it hands back runs against `queryClient`. */
function hook<T>(use: () => T) {
  const queryClient = createFoxingQueryClient();
  let got: T | undefined;
  const Probe = () => {
    got = use();
    return null;
  };
  const props = { api, queryClient, children: createElement(Probe) };
  renderToString(createElement(FoxingDataProvider, props));
  return { queryClient, write: got as T };
}

const LISTS = [keys.readsIndex, keys.clubsIndex, keys.accountClubs];

describe("the reads hooks", () => {
  it("making, publishing and deleting a read reread the old clubs lists as well as the reads", async () => {
    const writes = [
      () => hook(useCreateRead),
      () => hook(usePublishRead),
      () => hook(useDeleteRead),
    ] as const;
    for (const make of writes) {
      const { queryClient, write } = make();
      for (const key of LISTS) queryClient.setQueryData(key, { seeded: true });
      await write.run({ readId: "r1", title: "A read", timezone: "UTC" } as never);
      for (const key of LISTS) expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
    }
  });

  it("a pause and a new schedule read the page again and write nothing of their answer into it", async () => {
    const key = keys.readPage("r1");
    const page = { view: "seat", chapters: [{ chapterId: "mine" }] };
    const pause = hook(usePauseRead);
    pause.queryClient.setQueryData(key, page);
    await pause.write.run({ readId: "r1", days: 7 });
    expect(pause.queryClient.getQueryData(key)).toBe(page);
    expect(pause.queryClient.getQueryState(key)?.isInvalidated).toBe(true);

    const schedule = hook(useSetSchedule);
    schedule.queryClient.setQueryData(key, page);
    await schedule.write.run({ readId: "r1", chapterIds: ["c1"] });
    expect(schedule.queryClient.getQueryData(key)).toBe(page);
    expect(schedule.queryClient.getQueryState(key)?.isInvalidated).toBe(true);
  });
});
