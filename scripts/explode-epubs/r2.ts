// What the stages share: where the exploded books live in R2, how R2 is reached, and how a flag is read.
import { HeadObjectCommand, S3Client } from "@aws-sdk/client-s3";

export const R2_BUCKET = "foxing-epubs";
export const KEY_PREFIX = "reader";

function requireEnv(name: string): string {
  const v = process.env[name];
  if (!v) {
    console.error(`Missing ${name}`);
    process.exit(1);
  }
  return v;
}

/** R2's S3 API. Needs R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, and R2_SECRET_ACCESS_KEY. */
export const r2Client = () =>
  new S3Client({
    region: "auto",
    endpoint: `https://${requireEnv("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: requireEnv("R2_ACCESS_KEY_ID"),
      secretAccessKey: requireEnv("R2_SECRET_ACCESS_KEY"),
    },
  });

/** False only for an S3 "no such object" answer. Any other failure (credentials, network) stops the run, not read as "missing" and uploaded again. */
export async function existsInR2(r2: S3Client, key: string): Promise<boolean> {
  try {
    await r2.send(new HeadObjectCommand({ Bucket: R2_BUCKET, Key: key }));
    return true;
  } catch (e) {
    const err = e as { name?: string; $metadata?: { httpStatusCode?: number } };
    if (err.name === "NotFound" || err.$metadata?.httpStatusCode === 404) return false;
    throw e;
  }
}

/** The value after a flag: absent is null, and a flag with no value is an error (it would silently mean "every book"). */
export function strArg(flag: string): string | null {
  const i = process.argv.indexOf(flag);
  if (i < 0) return null;
  const value = process.argv[i + 1];
  if (!value || value.startsWith("--")) {
    console.error(`${flag} needs a value`);
    process.exit(1);
  }
  return value;
}

export function numArg(flag: string): number | null {
  const value = strArg(flag);
  if (value === null) return null;
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) {
    console.error(`${flag} needs a whole number, 1 or more`);
    process.exit(1);
  }
  return n;
}
