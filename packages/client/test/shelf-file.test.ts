import { expect, test } from "vitest";
import { readShelfFile, sendShelf } from "../src/shelf-file";

test("a date is read with a time, without a day, and in either export's form", () => {
  const read = (date: string) =>
    readShelfFile(`Title,Authors,Read Status,Last Date Read\nEmma,Jane Austen,read,${date}`)?.[0]
      ?.finishedAt;
  const noon = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime();
  for (const date of ["2024/03/05", "2024-03-05", "2024-03-05T09:30:00Z", "2024-03-05 09:30"])
    expect(read(date), date).toBe(noon(2024, 3, 5));
  expect(read("2024/03")).toBe(noon(2024, 3, 1));
  expect(read("")).toBeUndefined();
});

test("a Goodreads row's ISBN in either column, its page count, and its binding are read", () => {
  const rows = readShelfFile(
    [
      "Title,Author,ISBN,ISBN13,Number of Pages,Binding,Exclusive Shelf",
      'Emma,Jane Austen,"=""0141439580""","=""9780141439587""",474,Paperback,read',
      'Persuasion,Jane Austen,"=""080442957X""","=""""",,Kindle Edition,read',
      'Lady Susan,Jane Austen,"=""""","=""""",0,Unknown Binding,read',
    ].join("\n"),
  );
  expect(rows?.[0]).toMatchObject({ isbn: "9780141439587", pageCount: 474, format: "print" });
  expect(rows?.[1]).toMatchObject({ isbn: "080442957X", format: "ebook" });
  expect(rows?.[1]).not.toHaveProperty("pageCount");
  for (const key of ["isbn", "pageCount", "format"]) expect(rows?.[2]).not.toHaveProperty(key);
});

test("a binding or a StoryGraph format says print, ebook, or audiobook, or nothing", () => {
  const format = (header: string, kind: string) =>
    readShelfFile(`Title,${header}\nEmma,${kind},read`)?.[0]?.format;
  const kinds = {
    print: ["Paperback", "Hardcover", "Mass Market Paperback"],
    ebook: ["Kindle Edition", "ebook"],
    audiobook: ["Audiobook", "Audible Audio", "Audio CD"],
  };
  for (const [want, bindings] of Object.entries(kinds))
    for (const binding of bindings)
      expect(format("Binding,Exclusive Shelf", binding), binding).toBe(want);
  expect(format("Binding,Exclusive Shelf", "Board Book")).toBeUndefined();
  expect(format("Format,Read Status", "paperback")).toBe("print");
  expect(format("Format,Read Status", "audio")).toBe("audiobook");
  // StoryGraph's own number in the ISBN column is no ISBN.
  expect(readShelfFile("Title,ISBN/UID,Read Status\nEmma,B0ABC12345,read")?.[0]).not.toHaveProperty(
    "isbn",
  );
});

test("an import stops once the reader who chose the file is no longer signed in", async () => {
  const rows = readShelfFile(`Title,Read Status\n${"Emma,read\n".repeat(60)}`) ?? [];
  let sends = 0;
  const api = {
    post: async <T>(_path: string, body?: unknown) => {
      sends++;
      return { done: (body as { rows: unknown[] }).rows.length } as T;
    },
  };
  const sent = await sendShelf(api, rows, undefined, undefined, () => sends === 0);
  expect(sends).toBe(1);
  expect(sent.error).toBe("You signed out, so the import stopped.");
});
