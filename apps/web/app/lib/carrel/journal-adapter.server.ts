// Foxing's side of Carrel's site API (site-api owns the route, key, rate limit and body shapes). Every write goes through
// adminRepo's Journal functions (journalInput schema), audited in admin_audit_log with Carrel's changeId; nothing here
// writes journal_posts by a path of its own.
// A post credits one staff author (author_id), resolved from the file's display name on every save; a name that is no
// one's is refused, and a post with none credits Foxing. A write with the Carrel key has no session, so versions are
// credited to the post's author.
// Carrel holds scheduled posts and updates and sends each at its time, so the Journal has no schedules. A version is
// updated_at in ms.
// A rename moves the slug (the id and address) and leaves a 301 (journal_slug_redirects) for a post ever published.

import { RENDER_VERSION } from "@drdustinedwards/site-helpers/render/nomath";
import {
  ContentId,
  NotFoundError,
  RefusedError,
  VersionConflictError,
  type ContentDoc,
  type SiteAdapter,
  type WriteResult,
} from "@dustinedwards/site-api";
import { SEARCH_FIELDS } from "@dustinedwards/site-api/frontmatter";
import { adminEmails } from "@dustinedwards/site-runtime/access";
import { notFoundReport } from "@dustinedwards/site-runtime/not-found";
import { isUniqueViolation } from "@dustinedwards/site-runtime/d1";
import { adminRepo, createDb, type Db } from "@foxing/core";
import type { JournalPreview } from "../../context";
import {
  blankPost,
  creditOf,
  fieldsOf,
  FOXING,
  KIND,
  listFilter,
  notTrashed,
  previewPost,
  readSource,
  revisionItems,
  REVISION_PREFIX,
  summaryOf,
  UNSAVED_PREVIEW_SLUG,
  validated,
  versionOf,
  type JournalPost,
} from "./journal-rows.server";
import { HISTORY_KEYS, journalToSource, type JournalFields } from "./journal-source";
import { SITE_ORIGIN } from "../origins";
import { renderJournalBody } from "../journal-body.server";
import { journalMediaAdapter } from "./journal-media-adapter.server";

const CARREL_ACTOR = "carrel";

export function journalSiteAdapter(options: {
  env: Env;
  sourceIp: string | null;
  renderPreview?: (slug: string, post: JournalPreview) => Promise<Response>;
}): SiteAdapter {
  const { env, sourceIp, renderPreview } = options;
  const db: Db = createDb(env.DB);

  const namesOf = (ids: ReadonlyArray<string | null>) => adminRepo.journalPeopleNames(db, ids);

  async function fileOf(row: JournalPost): Promise<JournalFields> {
    return fieldsOf(row, creditOf(await namesOf([row.authorId]), row.authorId));
  }

  /** The staff account a file's authors name, or null for Foxing alone; `current` keeps a post's author after they leave staff. */
  async function authorIdFor(authors: string[], current: string | null): Promise<string | null> {
    const named = authors.filter((a) => a.toLowerCase() !== FOXING.toLowerCase());
    if (named.length === 0) return null;
    if (named.length > 1)
      throw new RefusedError("A Journal post credits one author: name one, or Foxing.");
    const wanted = named[0].toLowerCase();
    const staff = await adminRepo.listJournalStaff(db, adminEmails(env));
    if (current) staff.push({ id: current, name: (await namesOf([current])).get(current) ?? "" });
    const match = staff.find((s) => s.name.toLowerCase() === wanted);
    if (match) return match.id;
    const known = [FOXING, ...new Set(staff.map((s) => s.name).filter(Boolean))].join(", ");
    throw new RefusedError(
      `${named[0]} is not on Foxing's staff. A post credits one of: ${known}.`,
    );
  }

  /** A chart the page cannot draw (a label too long for the output scan) would take the whole post down, so the write is refused. */
  async function drawable(slug: string, content: string) {
    if (!content.includes(":::chart")) return;
    try {
      await renderJournalBody(db, slug, content);
    } catch (error) {
      const why = error instanceof Error ? error.message : String(error);
      throw new RefusedError(
        `A chart in this post cannot be drawn. Keep its labels short. ${why.slice(0, 300)}`,
      );
    }
  }

  async function rowValues(slug: string, fields: JournalFields, current: string | null) {
    await drawable(slug, fields.content);
    return { ...validated(slug, fields), authorId: await authorIdFor(fields.authors, current) };
  }

  async function audit(action: string, params: Record<string, unknown>) {
    await adminRepo.writeAuditLog(db, {
      action,
      params: { ...params, via: "carrel" },
      actor: CARREL_ACTOR,
      sourceIp,
    });
  }

  async function conflict(slug: string): Promise<VersionConflictError> {
    const now = await adminRepo.getJournalBySlug(db, slug);
    return new VersionConflictError(now ? versionOf(now) : null);
  }

  /** The post at the version the caller holds. A post that is gone answers `gone`: a conflict for a save, not found for the rest. */
  async function expected(
    slug: string,
    version: string,
    gone: Error = new VersionConflictError(null),
  ): Promise<JournalPost> {
    const row = await adminRepo.getJournalBySlug(db, slug);
    if (!row) throw gone;
    const current = versionOf(row);
    if (current !== version) throw new VersionConflictError(current);
    return row;
  }

  const held = (slug: string, version: string) => expected(slug, version, new NotFoundError());

  async function written(postId: string, changeId: string): Promise<WriteResult> {
    const row = await adminRepo.getJournalById(db, postId);
    if (!row) throw new Error(`journal post ${postId} was written and then could not be read`);
    const { version, status } = summaryOf(row);
    return { id: row.slug, version: version as string, status, changeId };
  }

  async function save(row: JournalPost, source: string, changeId: string): Promise<void> {
    const values = await rowValues(row.slug, readSource(source), row.authorId);
    const saved = await adminRepo.updateJournalPost(db, row.id, values, null, {
      expectedUpdatedAt: row.updatedAt,
    });
    if (!saved) throw await conflict(row.slug);
    await audit("journal.update", { id: row.id, slug: row.slug, changeId });
  }

  async function setPublished(
    slug: string,
    on: boolean,
    input: { expectedVersion: string; changeId: string; source?: string; publishedAt?: string },
  ) {
    const row = await expected(slug, input.expectedVersion);
    if (on) notTrashed(row);
    const publishedAt = input.publishedAt ? new Date(input.publishedAt) : undefined;
    // A new text and the publish are one write, so a conflict never leaves the text saved without the caller knowing.
    const done = await adminRepo.setJournalPublished(
      db,
      row.id,
      on,
      { expectedUpdatedAt: row.updatedAt },
      {
        publishedAt,
        values:
          input.source === undefined
            ? undefined
            : await rowValues(slug, readSource(input.source), row.authorId),
      },
    );
    if (!done) throw await conflict(slug);
    await audit(on ? "journal.publish" : "journal.unpublish", {
      id: row.id,
      slug,
      changeId: input.changeId,
      ...(on ? { firstPublish: !row.publishedAt } : {}),
      ...(input.source === undefined ? {} : { edited: true }),
      ...(publishedAt ? { publishedAt: input.publishedAt } : {}),
    });
    return written(row.id, input.changeId);
  }

  async function setTrashed(
    slug: string,
    trashed: boolean,
    input: { expectedVersion: string; changeId: string },
  ) {
    const row = await held(slug, input.expectedVersion);
    if (Boolean(row.trashedAt) === trashed)
      throw new RefusedError(
        trashed ? "This post is in the trash already." : "This post is not in the trash.",
      );
    const done = await adminRepo.setJournalTrashed(db, row.id, trashed, {
      expectedUpdatedAt: row.updatedAt,
    });
    if (!done) throw await conflict(slug);
    await audit(trashed ? "journal.trash" : "journal.restore", {
      id: row.id,
      slug,
      changeId: input.changeId,
    });
    return written(row.id, input.changeId);
  }

  const content: SiteAdapter["content"] = {
    filters: ["kind", "tag", "author", "published"],
    postFields: ["excerpt", "authors", "series", "seriesPart"],
    searchFields: SEARCH_FIELDS,
    publishedAtSettable: true,

    async list(query) {
      let offset = 0;
      if (query.cursor !== undefined) {
        if (!/^\d{1,9}$/.test(query.cursor))
          throw new RefusedError("The cursor is not one this site gave.");
        offset = Number(query.cursor);
      }
      const sort = query.sort ?? "updated";
      const dir = query.dir ?? (sort === "title" ? "asc" : "desc");
      const none = { items: [], nextCursor: null, total: 0, sorted: { sort, dir } };
      if (query.kind !== undefined && query.kind !== KIND) return none;
      let authorId: string | null | undefined;
      if (query.author !== undefined && query.author.toLowerCase() !== FOXING.toLowerCase()) {
        const wanted = query.author.toLowerCase();
        const person = (await adminRepo.listJournalAuthors(db)).find(
          (s) => s.name.toLowerCase() === wanted,
        );
        if (!person) return none;
        authorId = person.id;
      } else if (query.author !== undefined) authorId = null;
      const filter = listFilter(query, authorId);
      const [rows, total] = await Promise.all([
        adminRepo.listJournalAdmin(db, { ...filter, sort, dir, limit: query.limit + 1, offset }),
        adminRepo.countJournalAdmin(db, filter),
      ]);
      const page = rows.slice(0, query.limit);
      const names = await namesOf(page.map((row) => row.authorId));
      return {
        // A slug the contract's id grammar cannot carry is left out rather than failing the page.
        items: page
          .filter((row) => ContentId.safeParse(row.slug).success)
          .map((row) => summaryOf(row, creditOf(names, row.authorId))),
        nextCursor: rows.length > query.limit ? String(offset + query.limit) : null,
        total,
        sorted: { sort, dir },
      };
    },

    async get(id): Promise<ContentDoc | null> {
      const row = await adminRepo.getJournalBySlug(db, id);
      if (!row) return null;
      const fields = await fileOf(row);
      const summary = summaryOf(row, fields.authors[0]);
      return {
        ...summary,
        format: "markdown",
        source: journalToSource(fields),
        version: summary.version as string,
      };
    },

    // Keeps the stored status: a save to a live post edits it live, a new post starts as a draft.
    async saveDraft(id, input) {
      if (input.expectedVersion !== null) {
        const row = await expected(id, input.expectedVersion);
        notTrashed(row);
        await save(row, input.source, input.changeId);
        return written(row.id, input.changeId);
      }
      const existing = await adminRepo.getJournalBySlug(db, id);
      if (existing) throw new VersionConflictError(versionOf(existing));
      const { authorId, ...values } = await rowValues(id, readSource(input.source), null);
      let postId: string;
      try {
        postId = await adminRepo.createJournalPost(
          db,
          { ...values, slug: id, isPublished: false },
          authorId,
        );
      } catch (error) {
        if (isUniqueViolation(error)) throw await conflict(id);
        throw error;
      }
      await audit("journal.create", { id: postId, slug: id, changeId: input.changeId });
      return written(postId, input.changeId);
    },

    // A first publish from the Carrel key is allowed; setJournalPublished stamps published_at the first time.
    async publish(id, input) {
      return setPublished(id, true, input);
    },

    async unpublish(id, input) {
      return setPublished(id, false, input);
    },

    async setTags(id, input) {
      const row = await held(id, input.expectedVersion);
      notTrashed(row);
      await save(
        row,
        journalToSource({ ...(await fileOf(row)), tags: input.tags }),
        input.changeId,
      );
      return written(row.id, input.changeId);
    },

    async trash(id, input) {
      return setTrashed(id, true, input);
    },

    async restore(id, input) {
      return setTrashed(id, false, input);
    },

    // Only from the trash, so a live post never loses its address in one step.
    async delete(id, input) {
      const row = await held(id, input.expectedVersion);
      if (!row.trashedAt)
        throw new RefusedError("Move the post to the trash first: a delete cannot be undone.");
      if (!(await adminRepo.deleteJournalPost(db, row.id, { expectedUpdatedAt: row.updatedAt })))
        throw await conflict(id);
      await audit("journal.delete", { id: row.id, slug: id, changeId: input.changeId });
    },

    // The slug is the post's id and address, so both move and a preview link naming the old id stops working.
    async rename(id, input) {
      const row = await held(id, input.expectedVersion);
      const { newId } = input;
      validated(newId, await fileOf(row));
      if (await adminRepo.getJournalBySlug(db, newId))
        throw new RefusedError(`${newId} is already taken.`);
      const previousPath = row.publishedAt ? `/journal/${row.slug}` : null;
      let done: boolean;
      try {
        done = await adminRepo.renameJournalPost(
          db,
          row.id,
          newId,
          { redirect: previousPath !== null },
          { expectedUpdatedAt: row.updatedAt },
        );
      } catch (error) {
        if (isUniqueViolation(error)) throw new RefusedError(`${newId} is already taken.`);
        throw error;
      }
      if (!done) throw await conflict(id);
      await audit("journal.rename", {
        id: row.id,
        slug: newId,
        from: id,
        changeId: input.changeId,
      });
      return { ...(await written(row.id, input.changeId)), previousPath };
    },

    async revisions(id) {
      const row = await adminRepo.getJournalBySlug(db, id);
      if (!row) return null;
      const earlier = await adminRepo.listJournalVersions(db, row.id);
      const names = await namesOf([
        row.authorId,
        ...earlier.flatMap((v) => [v.savedBy, v.authorId]),
      ]);
      return revisionItems(row, earlier, names, versionOf(row));
    },

    async revisionSource(id, version) {
      const row = await adminRepo.getJournalBySlug(db, id);
      if (!row) return null;
      if (version === versionOf(row)) return journalToSource(await fileOf(row));
      if (!version.startsWith(REVISION_PREFIX)) return null;
      const earlier = await adminRepo.getJournalVersion(
        db,
        row.id,
        version.slice(REVISION_PREFIX.length),
      );
      if (!earlier) return null;
      const text = { title: earlier.title, excerpt: earlier.excerpt, content: earlier.content };
      if (!earlier.fields)
        return journalToSource({ ...(await fileOf(row)), ...text }, HISTORY_KEYS);
      const { slug: _slug, ...kept } = earlier.fields;
      const author = creditOf(await namesOf([earlier.authorId]), earlier.authorId);
      // A version kept before the search fields has none; those stay as the post has them now.
      return journalToSource({ ...(await fileOf(row)), ...kept, ...text, authors: [author] });
    },
  };

  // Drawn by the journal route from the file in hand, not the stored row: nothing is written or cached; marked noindex.
  async function render(input: { id?: string; source: string }): Promise<string> {
    if (!renderPreview) throw new Error("this site API was built without a preview renderer");
    const slug = input.id ?? UNSAVED_PREVIEW_SLUG;
    const stored = input.id ? await adminRepo.getJournalBySlug(db, input.id) : null;
    // A bare body with no front matter still previews as an untitled post; a save refuses it.
    const fields: JournalFields = input.source.startsWith("---")
      ? readSource(input.source)
      : {
          ...fieldsOf({ ...blankPost(slug), title: "Untitled" }, FOXING),
          content: input.source,
        };
    const values = await rowValues(slug, fields, stored?.authorId ?? null);
    const post = previewPost(stored, slug, values);
    const page = await renderPreview(slug, post);
    if (!page.ok) throw new Error(`the journal route answered a preview with ${page.status}`);
    return page.text();
  }

  return {
    site: { id: "foxing", name: "Foxing", origin: SITE_ORIGIN },
    content,
    renderVersion: RENDER_VERSION,
    preview: { render },
    media: journalMediaAdapter({ env, audit }),
    insight: { notFound: (options) => notFoundReport(env.DB, options) },
  };
}
