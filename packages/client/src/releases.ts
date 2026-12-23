// A writer's own books: the book, its stated rights, and its chapters. A typed chapter goes as JSON; a Word file or an EPUB goes as the
// raw file. Every write rereads the book's page, and the list when the list shows what changed.
import type * as W from "@foxing/types";
import { useSeededQuery } from "capsomer/react/data";
import { path, qs } from "./http";
import { keys } from "./keys";
import { useApi } from "./provider";
import { useClockedQuery, useWrite, whilePreparing } from "./query";

const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

export function useReleases<S extends W.ReleaseCard[] | undefined = undefined>(seed?: S) {
  const api = useApi();
  return useSeededQuery(
    {
      queryKey: keys.releases,
      queryFn: () => api.get<{ releases: W.ReleaseCard[] }>("/releases").then((r) => r.releases),
    },
    seed,
  );
}

export function useRelease<S extends W.ReleasePage | undefined = undefined>(id: string, seed?: S) {
  const api = useApi();
  return useClockedQuery(
    {
      queryKey: keys.release(id),
      queryFn: () =>
        api.get<{ release: W.ReleasePage }>(path`/releases/${id}`).then((r) => r.release),
    },
    whilePreparing((release: W.ReleasePage) => release.importStatus === "preparing"),
    seed,
  );
}

export function useCreateRelease() {
  const api = useApi();
  return useWrite<W.CreateReleaseInput, { release: W.ReleasePage }>({
    write: (input) => api.post("/releases", { ...input }),
    invalidates: () => [keys.releases],
  });
}

export function useUpdateRelease() {
  const api = useApi();
  return useWrite<{ id: string } & W.UpdateReleaseInput, { release: W.ReleasePage }>({
    write: ({ id, ...input }) => api.patch(path`/releases/${id}`, input),
    invalidates: () => [keys.releases],
  });
}

/** `withdrawn` is true when readers already had the book: it is kept, with their notes, and closed to new readers. */
export function useDeleteRelease() {
  const api = useApi();
  return useWrite<{ id: string }, { withdrawn: boolean }>({
    write: ({ id }) => api.delete(path`/releases/${id}`),
    invalidates: () => [keys.releases],
  });
}

/** An EPUB, sent as the raw file, split into chapters after the answer: the page says `preparing` until it is done. */
export function useImportRelease() {
  const api = useApi();
  return useWrite<{ id: string; file: File }, { release: W.ReleasePage }>({
    write: ({ id, file }) =>
      api.post(path`/releases/${id}/import`, new Blob([file], { type: "application/epub+zip" })),
    invalidates: () => [keys.releases],
  });
}

/** A chapter's text: typed (Markdown or HTML), or a Word file sent as it is with its fields in the address. */
type PutReleaseChapterVars = { id: string } & (
  | W.PutReleaseChapterInput
  | (Pick<W.PutReleaseChapterInput, "chapterId" | "title" | "status"> & { file: File })
);

export function usePutReleaseChapter() {
  const api = useApi();
  return useWrite<PutReleaseChapterVars, { chapter: W.BookChapter }>({
    write: ({ id, ...input }) => {
      if (!("file" in input)) return api.post(path`/releases/${id}/chapters`, { ...input });
      const { file, title, status, chapterId } = input;
      return api.post(
        path`/releases/${id}/chapters` + qs({ title, status, chapterId }),
        new Blob([file], { type: DOCX }),
      );
    },
    invalidates: () => [keys.releases],
  });
}

/** A chapter's cleaned text, for its writer to change or a co-leader to read early. */
export function useReleaseChapter(id: string, chapterId: string | null) {
  const api = useApi();
  return useSeededQuery({
    queryKey: keys.releaseChapter(id, chapterId ?? ""),
    queryFn: () => api.get<W.ReleaseChapterText>(path`/releases/${id}/chapters/${chapterId ?? ""}`),
    enabled: chapterId !== null,
  });
}
