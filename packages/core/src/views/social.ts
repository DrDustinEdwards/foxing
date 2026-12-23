// Social views in their /api/v1 wire shape (@foxing/types). Visibility resolves here, server-side (socialDomain.visibleVisibilitiesFor); no caller re-implements it.
import type * as W from "@foxing/types";
import { localYear } from "../domain/library";
import type { Db } from "../db";
import * as recapDomain from "../domain/recap";
import * as socialDomain from "../domain/social";
import { writerRow } from "../domain/writers";
import * as annotationsRepo from "../repositories/annotations";
import * as catalogRepo from "../repositories/catalog";
import * as diaryRepo from "../repositories/diary";
import * as libraryRepo from "../repositories/library";
import * as profilesRepo from "../repositories/profiles";
import * as reactionsRepo from "../repositories/reactions";
import * as recapRepo from "../repositories/recap";
import * as safetyRepo from "../repositories/safety";
import * as socialRepo from "../repositories/social";
import { finishedSpread } from "./library";
import { hasPublicProfile, isPublicPref } from "../domain/visibility";
import { bookRefs, ms } from "./wire";

export async function feed(db: Db, viewerId: string, cursor: string | null): Promise<W.FeedPage> {
  const page = await socialDomain.getFeed(db, viewerId, { cursor });
  const actorIds: string[] = [];
  const bookIds: string[] = [];
  for (const item of page.items) {
    if (item.kind === "activity") {
      actorIds.push(item.event.userId);
      if (item.event.bookId) bookIds.push(item.event.bookId);
    }
  }
  const [actors, books] = await Promise.all([
    profilesRepo.getProfileSummaries(db, actorIds),
    bookRefs(db, bookIds),
  ]);
  const rows = page.items.map((item): W.FeedRow => {
    if (item.kind === "activity") {
      const e = item.event;
      const b = e.bookId ? books.get(e.bookId) : undefined;
      return {
        kind: "activity",
        id: e.id,
        type: e.type,
        actor: actors.get(e.userId) ?? null,
        book: b ? { id: b.id, title: b.title, slug: b.slug, coverUrl: b.coverUrl } : null,
        data: (e.data ?? {}) as Record<string, unknown>,
        createdAt: ms(e.createdAt) ?? 0,
      };
    }
    return {
      kind: "follower",
      id: item.notification.id,
      actorLabel: item.notification.body ?? "Someone started following you.",
      createdAt: ms(item.createdAt) ?? 0,
    };
  });
  return { rows, nextCursor: page.nextCursor };
}

async function diaryEntries(db: Db, entries: diaryRepo.DiaryEntry[]): Promise<W.DiaryEntry[]> {
  const books = await bookRefs(
    db,
    entries.map((d) => d.bookId),
  );
  return entries.map((d) => ({
    id: d.id,
    bookId: d.bookId,
    book: books.get(d.bookId) ?? null,
    ratingHalf: d.ratingHalf,
    review: d.review,
    containsSpoilers: d.containsSpoilers,
    visibility: d.visibility as W.Visibility,
    logDate: ms(d.logDate),
    ...(d.heldAt ? { held: true } : {}),
  }));
}

export async function profilePage(
  db: Db,
  username: string,
  viewerId: string | null,
): Promise<W.ProfilePage | null> {
  const profile = await profilesRepo.getProfileByUsername(db, username);
  if (!profile || (await safetyRepo.hasBlocked(db, viewerId, profile.id))) return null;

  const isOwner = viewerId === profile.id;
  // A non-public profile shows a "private" notice to everyone but its owner, with just
  // enough identity to confirm the account exists.
  if (!isOwner && !isPublicPref(profile.visibility?.profile)) {
    return {
      isPrivate: true,
      profile: {
        id: profile.id,
        username: profile.username,
        displayName: profile.displayName,
        avatarUrl: profile.avatarUrl,
      },
    };
  }

  // The books being read and finished follow the owner's progress visibility: private means only the
  // owner sees them.
  const showProgress = isOwner || isPublicPref(profile.visibility?.progress);
  const allowed = await socialDomain.visibleVisibilitiesFor(db, profile.id, viewerId);
  const [
    diary,
    lists,
    activity,
    followerCount,
    followingCount,
    isFollowing,
    viewerHasAsCloseFriend,
    currentlyReading,
    booksRead,
    highlightCount,
    publicShelves,
    finishedBooks,
    publicHighlights,
    writes,
  ] = await Promise.all([
    diaryRepo.listEntriesForUser(db, profile.id, viewerId, allowed, { limit: 30 }),
    socialRepo.listListsForUser(db, profile.id, { publicOnly: !isOwner }),
    socialRepo.listActivityForUser(db, profile.id, viewerId, allowed, { limit: 30 }),
    socialRepo.countFollowers(db, profile.id),
    socialRepo.countFollowing(db, profile.id),
    viewerId ? socialRepo.isFollowing(db, viewerId, profile.id) : false,
    viewerId ? socialRepo.isCloseFriend(db, viewerId, profile.id) : false,
    showProgress ? libraryRepo.listCurrentlyReading(db, profile.id, viewerId, 6) : [],
    showProgress ? libraryRepo.countFinishedBooks(db, profile.id, viewerId) : null,
    annotationsRepo.countHighlights(db, profile.id, true),
    libraryRepo.listPublicShelves(db, profile.id, viewerId),
    showProgress ? libraryRepo.listFinishedBooks(db, profile.id, viewerId, 8) : [],
    annotationsRepo.listPublicHighlights(db, profile.id, 6),
    writerRow(db, profile.id),
  ]);

  return {
    isPrivate: false,
    year: localYear(Date.now(), profile.timezone),
    profile: {
      id: profile.id,
      username: profile.username,
      displayName: profile.displayName,
      avatarUrl: profile.avatarUrl,
      bio: profile.bio,
      favoriteGenres: (profile.favoriteGenres ?? []).map(catalogRepo.genreLabel),
      createdAt: ms(profile.createdAt),
    },
    isOwner,
    hasWriterPage: writes?.visibility === "public",
    isFollowing,
    viewerHasAsCloseFriend,
    followerCount,
    followingCount,
    booksRead,
    highlightCount,
    publicShelves,
    finishedBooks,
    publicHighlights: publicHighlights.map((h) => ({
      id: h.id,
      selectedText: h.selectedText,
      bookTitle: h.bookTitle,
      bookSlug: h.bookSlug,
    })),
    currentlyReading: currentlyReading.map((b) => ({
      bookId: b.bookId,
      title: b.title,
      author: b.author,
      slug: b.slug,
      coverUrl: b.coverUrl,
      progressPct: b.progressPct,
    })),
    diary: await diaryEntries(db, diary),
    lists: lists.map((l) => ({
      id: l.id,
      title: l.title,
      slug: l.slug,
      description: l.description,
      isPublic: l.isPublic,
    })),
    activity: activity.map((a) => ({
      id: a.id,
      type: a.type,
      bookId: a.bookId,
      data: (a.data ?? {}) as Record<string, unknown>,
      visibility: a.visibility as W.Visibility,
      createdAt: ms(a.createdAt) ?? 0,
    })),
  };
}

export async function diary(db: Db, userId: string): Promise<W.DiaryEntry[]> {
  const all = ["private", "friends", "public"];
  // The whole of it: the page counts, sorts, and filters what one person wrote, and marks a book they logged before.
  const entries = await diaryRepo.listEntriesForUser(db, userId, userId, all);
  return diaryEntries(db, entries);
}

/** One diary entry, or null when the viewer may not see it (author: all; close friend: friends and public; else public),
 *  or when the screen holds it, or its author's profile is private. */
export async function diaryEntry(
  db: Db,
  entryId: string,
  viewerId: string | null,
): Promise<W.DiaryEntry | null> {
  const entry = await diaryRepo.getEntryById(db, entryId);
  if (!entry || (await safetyRepo.hasBlocked(db, viewerId, entry.userId))) return null;
  if (viewerId !== entry.userId && (entry.heldAt || !(await hasPublicProfile(db, entry.userId))))
    return null;
  const visible = await socialDomain.visibleVisibilitiesFor(db, entry.userId, viewerId);
  if (!visible.includes(entry.visibility)) return null;
  if (!(await catalogRepo.getBookById(db, entry.bookId, viewerId))) return null;
  return (await diaryEntries(db, [entry]))[0] ?? null;
}

/** Those of the ids that still have a profile, in the ids' order. */
const picker = (summaries: Map<string, W.ProfileSummary>) => (ids: string[]) =>
  ids.flatMap((id) => summaries.get(id) ?? []);

export async function people(db: Db, viewerId: string): Promise<W.PeoplePage> {
  const [followingIds, followerIds, closeFriendIds] = await Promise.all([
    socialRepo.listFollowingIds(db, viewerId),
    socialRepo.listFollowerIds(db, viewerId),
    socialRepo.listCloseFriendIds(db, viewerId),
  ]);
  const summaries = await profilesRepo.getProfileSummaries(db, [
    ...followingIds,
    ...followerIds,
    ...closeFriendIds,
  ]);
  const pick = picker(summaries);
  const following = new Set(followingIds);
  const close = new Set(closeFriendIds);
  return {
    following: pick(followingIds).map((p) => ({ ...p, isClose: close.has(p.id) })),
    followers: pick(followerIds).map((p) => ({ ...p, isFollowing: following.has(p.id) })),
    closeFriends: pick(closeFriendIds),
  };
}

export async function closeFriends(db: Db, userId: string): Promise<W.ProfileSummary[]> {
  const ids = await socialRepo.listCloseFriendIds(db, userId);
  return picker(await profilesRepo.getProfileSummaries(db, ids))(ids);
}

export async function blocked(db: Db, viewerId: string): Promise<W.ProfileSummary[]> {
  const ids = await safetyRepo.listBlockedIds(db, viewerId);
  const summaries = await profilesRepo.getProfileSummaries(db, ids);
  return picker(summaries)(ids);
}

export async function myLists(db: Db, userId: string): Promise<W.MyList[]> {
  const [rows, summaries] = await Promise.all([
    socialRepo.listListsForUser(db, userId),
    socialRepo.listSummariesForUser(db, userId),
  ]);
  const summary = new Map(summaries.map((s) => [s.listId, s]));
  return rows.map((l) => ({
    id: l.id,
    title: l.title,
    description: l.description,
    isPublic: l.isPublic,
    bookCount: summary.get(l.id)?.bookCount ?? 0,
    covers: summary.get(l.id)?.covers ?? [],
  }));
}

export async function listPage(
  db: Db,
  listId: string,
  viewerId: string | null,
): Promise<W.ListPage | null> {
  const list = await socialRepo.getListById(db, listId);
  if (!list || (await safetyRepo.hasBlocked(db, viewerId, list.userId))) return null;
  const isOwner = viewerId === list.userId;
  if (!isOwner && !(list.isPublic && (await hasPublicProfile(db, list.userId)))) return null;

  const [entries, owner, likeCount, liked] = await Promise.all([
    socialRepo.listBooks(db, list.id, viewerId),
    profilesRepo.getProfileSummaries(db, [list.userId]),
    reactionsRepo.countReactions(db, "reading_list", list.id, "like"),
    viewerId ? reactionsRepo.hasReacted(db, viewerId, "reading_list", list.id, "like") : false,
  ]);
  const books = await catalogRepo.getBooksByIds(
    db,
    entries.map((e) => e.bookId),
  );
  const byId = new Map(books.map((b) => [b.id, b]));
  return {
    list: {
      id: list.id,
      title: list.title,
      description: list.description,
      isPublic: list.isPublic,
    },
    isOwner,
    owner: owner.get(list.userId) ?? null,
    likeCount,
    liked,
    books: entries.map((e) => ({
      bookId: e.bookId,
      note: e.note,
      position: e.position,
      book: byId.get(e.bookId) ?? null,
    })),
  };
}

export async function recap(
  db: Db,
  target: { userId: string } | { username: string },
  year: number,
  viewerId: string | null,
): Promise<W.RecapPage | null> {
  const p =
    "userId" in target
      ? await profilesRepo.getProfileById(db, target.userId)
      : await profilesRepo.getProfileByUsername(db, target.username);
  if (!p || (await safetyRepo.hasBlocked(db, viewerId, p.id))) return null;
  if ("username" in target && viewerId !== p.id && !isPublicPref(p.visibility?.profile)) {
    return null;
  }
  const [recap, spread, mostHighlighted] = await Promise.all([
    recapDomain.getRecap(db, p.id, viewerId, year, p.timezone ?? null),
    finishedSpread(db, p.id, viewerId, year, p.timezone ?? null),
    viewerId === p.id ? recapRepo.mostHighlightedInYear(db, p.id, year, p.timezone ?? null) : null,
  ]);
  return {
    recap,
    displayName: p.displayName ?? p.username,
    username: p.username,
    ...spread,
    mostHighlighted,
  };
}
