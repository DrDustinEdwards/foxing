import { describe, expect, it } from "vitest";
import {
  bookTalkPath,
  chapterLine,
  forumChapterPath,
  isChapterClosed,
  noThreadsLine,
  threadContext,
  threadHome,
} from "../lib/forum-words";

const read = { id: "r1", slug: "emma-in-may", title: "Emma in May" };
const forum = { id: "f1", slug: null, title: "Emma", bookSlug: "emma" };

describe("a book's talk page", () => {
  it("counts an open chapter's posts", () => {
    expect(chapterLine({ open: true, postCount: 0 })).toBe("0 posts");
    expect(chapterLine({ open: true, postCount: 1 })).toBe("1 post");
    expect(chapterLine({ open: true, postCount: 12 })).toBe("12 posts");
  });

  it("says nothing of what is in a closed chapter", () => {
    expect(chapterLine({ open: false, postCount: 7 })).toBe("Opens when you get here");
  });

  it("asks for a chapter's thread on the talk page's own address", () => {
    expect(bookTalkPath("emma")).toBe("/book/emma/talk");
    expect(forumChapterPath("emma", "ch 1")).toBe("/book/emma/talk?chapter=ch%201");
  });

  it("leads a forum's thread back to the book's talk, and a read's to the read", () => {
    expect(threadHome(forum)).toBe("/book/emma/talk");
    expect(threadHome(read)).toBe("/reads/r1");
    expect(threadContext(forum)).toBe("Talk about Emma");
    expect(threadContext(read)).toBe("Emma in May");
  });

  it("knows the refusal of a chapter not yet reached", () => {
    expect(isChapterClosed({ status: 403, code: "chapter_closed" })).toBe(true);
    expect(isChapterClosed({ status: 404, code: "not_found" })).toBe(false);
    expect(isChapterClosed(null)).toBe(false);
  });

  it("words an empty list of discussions", () => {
    expect(noThreadsLine(null)).toBe("No discussions yet.");
    expect(noThreadsLine({ isPending: true, isError: false })).toBe("Searching...");
    expect(noThreadsLine({ isPending: false, isError: true })).toBe(
      "The search did not work. Try again.",
    );
    expect(noThreadsLine({ isPending: false, isError: false })).toBe("Nothing mentions that.");
  });
});
