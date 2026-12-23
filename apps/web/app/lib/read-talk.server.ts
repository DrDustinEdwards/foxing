// What a read's thread and chapter pages load: the signed-in reader, and whether they lead the read.
import { createDb, DomainError, readGate } from "@foxing/core";
import { redirect, type RouterContextProvider } from "react-router";
import { cloudflareContext } from "~/context";
import { requireProfile } from "./profile.server";

/** A page the gate does not show is "not found", exactly as its API answers, unless `elsewhere` says where it is. A refusal is said as it is. */
export async function gated<T>(
  load: () => Promise<T | null>,
  elsewhere?: () => Promise<string | null>,
): Promise<T> {
  try {
    const page = await load();
    if (page) return page;
  } catch (err) {
    if (!(err instanceof DomainError)) throw err;
    if (err.status !== 404) throw new Response(err.message, { status: err.status });
  }
  const at = await elsewhere?.();
  if (at) throw redirect(at);
  throw new Response("Not found", { status: 404 });
}

export async function seatViewer(context: Readonly<RouterContextProvider>, request: Request) {
  const { env } = context.get(cloudflareContext);
  const { user } = await requireProfile(env, request);
  const db = createDb(env.DB);
  return {
    db,
    viewerId: user.id,
    leads: async (readId: string) => !!(await readGate(db, user.id, readId))?.leads,
  };
}
