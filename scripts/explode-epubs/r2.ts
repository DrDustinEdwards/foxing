// What stage 2 and stage 3 share: where the exploded books live in R2, and how an R2 answer is read.
export const R2_ACCOUNT_ID = "f852925ce701e6c56f6feae83f0eb2d3";
export const R2_BUCKET = "foxing-epubs";
export const KEY_PREFIX = "reader";

/** True only for an S3 "no such object" answer. Any other failure (credentials, network) must stop the run, not read as "missing" and trigger re-uploads. */
export function isNotFound(e: unknown): boolean {
  const err = e as { name?: string; $metadata?: { httpStatusCode?: number } };
  return (
    err?.name === "NotFound" || err?.name === "NoSuchKey" || err?.$metadata?.httpStatusCode === 404
  );
}

/** The value after a flag, as a number: absent is null, a non-number is an error (it would silently mean "no limit"). */
export function numArg(args: string[], flag: string): number | null {
  const i = args.indexOf(flag);
  if (i < 0) return null;
  const n = Number(args[i + 1]);
  if (!args[i + 1] || !Number.isFinite(n) || n < 0) {
    console.error(`${flag} needs a number`);
    process.exit(1);
  }
  return n;
}
