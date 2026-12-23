import { expect, test } from "vitest";
import { readShelfFile } from "../src/shelf-file";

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
