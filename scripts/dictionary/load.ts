// Fills dictionary_words from Wiktionary's English entries. The app never writes that table and no migration does: this
// is its one writer, run by the "Load dictionary" workflow (.github/workflows/dictionary-load.yml) or by hand.
//
// The source is kaikki.org's Wiktextract file, one JSON line per word and part of speech:
//   https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl  (3.4 GB, rebuilt from each Wiktionary dump)
// Wiktionary's text is CC BY-SA 4.0; what is kept of it, and why, is packages/core/src/domain/dictionary.ts.
//
// Run from the repo root:
//   node scripts/dictionary/load.ts <file.jsonl> --dry-run          count only, write nothing
//   node scripts/dictionary/load.ts <file.jsonl> --sqlite <db file> a local D1 file (apps/web/.wrangler/state/v3/d1/...)
//   node scripts/dictionary/load.ts <file.jsonl> --remote           the live database, through Cloudflare's D1 API;
//       needs CLOUDFLARE_API_TOKEN (D1 write), CLOUDFLARE_ACCOUNT_ID and D1_DATABASE_ID
// Each write is INSERT OR REPLACE in small statements, so the site keeps answering while it runs, a second run
// refreshes every word, and a run that stops can simply be started again. Undo: DELETE FROM dictionary_words.
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import {
  DICTIONARY_LANGUAGE,
  MAX_WORD_LENGTH,
  mergeSenses,
  sensesFromWiktextract,
  type StoredSense,
  type WiktextractEntry,
} from "../../packages/core/src/domain/dictionary.ts";

// D1 refuses a statement over 100,000 bytes (developers.cloudflare.com/d1/platform/limits); a request carries a batch of them.
const STATEMENT_BYTES = 90_000;
const STATEMENTS_PER_REQUEST = 8;
/** The file holds about 1.4 million words; far fewer is a cut-off or changed file. */
const FEWEST_WORDS = 1_000_000;
/** One word in this many is read back from the live database after the load. */
const SAMPLE_EVERY = 20_000;
const INSERT = "INSERT OR REPLACE INTO dictionary_words (language, word, senses) VALUES ";

type Send = (statements: string[]) => Promise<void>;

const quote = (text: string) => `'${text.replaceAll("'", "''")}'`;

/** One row as a VALUES tuple. JSON has already escaped any control character in the senses. */
function rowSql(word: string, senses: StoredSense[]): string {
  return `(${quote(DICTIONARY_LANGUAGE)},${quote(word)},${quote(JSON.stringify(senses))})`;
}

type D1Answer = { success?: boolean; result?: { results?: Record<string, unknown>[] }[] };

class Refused extends Error {}

/** Runs statements on the live database through Cloudflare's API, trying again when the service is busy. */
function remote(): (statements: string[]) => Promise<D1Answer> {
  const {
    CLOUDFLARE_API_TOKEN: token,
    CLOUDFLARE_ACCOUNT_ID: account,
    D1_DATABASE_ID: db,
  } = process.env;
  if (!token || !account || !db) {
    throw new Error(
      "--remote needs CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID and D1_DATABASE_ID",
    );
  }
  const url = `https://api.cloudflare.com/client/v4/accounts/${account}/d1/database/${db}/query`;
  return async (statements) => {
    const body = JSON.stringify({ batch: statements.map((sql) => ({ sql })) });
    for (let attempt = 1; ; attempt++) {
      let problem: string;
      try {
        const res = await fetch(url, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
          body,
        });
        const text = await res.text();
        // A refused statement will be refused again; only a busy or failing service is worth another try.
        if (res.status < 500 && res.status !== 429) {
          const answer = JSON.parse(text) as D1Answer;
          if (res.ok && answer.success) return answer;
          throw new Refused(`D1 refused the batch: ${res.status} ${text.slice(0, 500)}`);
        }
        problem = `${res.status} ${text.slice(0, 500)}`;
      } catch (err) {
        if (err instanceof Refused) throw err;
        problem = String(err);
      }
      if (attempt === 6) throw new Error(`D1 did not take the batch after 6 tries: ${problem}`);
      await new Promise((r) => setTimeout(r, attempt * 5000));
    }
  };
}

async function sqliteSend(file: string): Promise<Send> {
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(file);
  return async (statements) => {
    db.exec("BEGIN");
    for (const sql of statements) db.exec(sql);
    db.exec("COMMIT");
  };
}

async function main() {
  const [file, mode, target] = process.argv.slice(2);
  if (!file || !["--dry-run", "--sqlite", "--remote"].includes(mode ?? "")) {
    console.error(
      "usage: node scripts/dictionary/load.ts <file.jsonl> --dry-run | --sqlite <db file> | --remote",
    );
    process.exit(1);
  }
  let send: Send = async () => {};
  const live = mode === "--remote" ? remote() : null;
  if (live) {
    send = async (statements) => {
      await live(statements);
    };
  }
  if (mode === "--sqlite") {
    if (!target) throw new Error("--sqlite needs the database file");
    send = await sqliteSend(target);
  }

  const count = { lines: 0, words: 0, senses: 0, skipped: 0, bytes: 0, requests: 0 };
  const seen = new Set<string>();
  const sample: { word: string; senses: string }[] = [];
  let statements: string[] = [];
  let rows: string[] = [];
  let rowBytes = 0;

  const flushStatement = async (last = false) => {
    if (rows.length) statements.push(INSERT + rows.join(","));
    rows = [];
    rowBytes = 0;
    if (statements.length === STATEMENTS_PER_REQUEST || (last && statements.length)) {
      await send(statements);
      count.requests++;
      statements = [];
      if (count.requests % 50 === 0) console.log(`${count.words} words written`);
    }
  };

  const writeWord = async (word: string, lines: StoredSense[][]) => {
    const senses = mergeSenses(lines);
    // A control character is never part of a word, and a NUL would end the statement.
    // oxlint-disable-next-line no-control-regex -- finding them is the point
    if (!senses.length || word.length > MAX_WORD_LENGTH || /[\u0000-\u001f]/.test(word)) {
      count.skipped++;
      return;
    }
    // The file keeps a word's lines together; one coming back later would replace the row written first.
    if (seen.has(word))
      throw new Error(`"${word}" appears twice in the file, apart: the file's order changed`);
    seen.add(word);
    const row = rowSql(word, senses);
    const bytes = Buffer.byteLength(row) + 1;
    if (bytes > STATEMENT_BYTES - INSERT.length)
      throw new Error(`"${word}" is ${bytes} bytes, more than one D1 statement holds`);
    if (rowBytes + bytes > STATEMENT_BYTES - INSERT.length) await flushStatement();
    rows.push(row);
    if (count.words % SAMPLE_EVERY === 0) sample.push({ word, senses: JSON.stringify(senses) });
    rowBytes += bytes;
    count.words++;
    count.senses += senses.length;
    count.bytes += bytes;
  };

  let word: string | null = null;
  let lines: StoredSense[][] = [];
  for await (const line of createInterface({
    input: createReadStream(file),
    crlfDelay: Infinity,
  })) {
    if (!line) continue;
    count.lines++;
    const entry = JSON.parse(line) as WiktextractEntry;
    if (!entry.word) continue;
    if (entry.word !== word) {
      if (word !== null) await writeWord(word, lines);
      word = entry.word;
      lines = [];
    }
    lines.push(sensesFromWiktextract(entry));
  }
  if (word !== null) await writeWord(word, lines);
  await flushStatement(true);
  if (mode === "--dry-run" && count.words < FEWEST_WORDS)
    throw new Error(
      `Only ${count.words} words in the file, under ${FEWEST_WORDS}: not loading it.`,
    );

  console.log(
    `${count.lines} lines read. ${count.words} words and ${count.senses} senses ${mode === "--dry-run" ? "would be written" : "written"} ` +
      `in ${count.requests} requests (${Math.round(count.bytes / 1e6)} MB); ${count.skipped} words skipped (nothing a reader looks up).`,
  );
  const check = `SELECT count(*) AS n FROM dictionary_words WHERE language = '${DICTIONARY_LANGUAGE}'`;
  if (!live) {
    console.log(`Check: ${check} should be ${count.words}.`);
    return;
  }
  const stored = Number((await live([check])).result?.[0]?.results?.[0]?.n);
  console.log(`The database now holds ${stored} words.`);
  // More than were written is an earlier load's words that Wiktionary has since dropped; fewer is a failed load.
  if (!(stored >= count.words))
    throw new Error(`Expected at least ${count.words} words, found ${stored}.`);
  // The count passes on a refresh whatever this run did, so a sample of its rows is compared by what they hold.
  const words = sample.map((s) => quote(s.word)).join(",");
  const read = `SELECT word, senses FROM dictionary_words WHERE language = ${quote(DICTIONARY_LANGUAGE)} AND word IN (${words})`;
  const found = new Map(
    (await live([read])).result?.[0]?.results?.map((r) => [r.word, r.senses]) ?? [],
  );
  const wrong = sample.filter((s) => found.get(s.word) !== s.senses).map((s) => s.word);
  if (wrong.length) throw new Error(`Not stored as written: ${wrong.join(", ")}.`);
  console.log(`${sample.length} words read back, each as written.`);
}

await main();
