// Better Auth tables. Property names MUST match Better Auth's field names: the Drizzle adapter maps by property, not SQL column. Better Auth
// supplies ids and timestamps; the app never writes these tables directly.
import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { bool, cascadeFk, createdAt, idPk, ts } from "./_helpers";

export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" }).notNull().default(false),
  image: text("image"),
  /** Which listing sent the sign-up (the web app's signup-source.ts), or null. */
  signupSource: text("signup_source"),
  createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
});

export const session = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: cascadeFk("user_id", () => user.id),
    // site-runtime ./sign-in `sessionDetails` (SESSION_DETAILS_SQL): the coarse place, kept up
    // with use, and the random id of the browser's device cookie, never sent to a browser.
    location: text("location"),
    deviceId: text("device_id"),
  },
  (t) => [index("session_user_id_idx").on(t.userId)],
);

export const account = sqliteTable(
  "account",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: cascadeFk("user_id", () => user.id),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: integer("access_token_expires_at", { mode: "timestamp_ms" }),
    refreshTokenExpiresAt: integer("refresh_token_expires_at", { mode: "timestamp_ms" }),
    scope: text("scope"),
    password: text("password"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("account_user_id_idx").on(t.userId)],
);

export const verification = sqliteTable(
  "verification",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (t) => [index("verification_identifier_idx").on(t.identifier)],
);

// Better Auth's sign-in rate limit (site-runtime ./sign-in keeps it in the database, one
// atomic count per request, never KV).
export const rateLimit = sqliteTable("rate_limit", {
  id: text("id").primaryKey(),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: integer("last_request").notNull(),
});

// A person's passkeys (site-runtime ./sign-in, Better Auth's passkey plugin). The public
// half only: the private key never leaves the person's device.
export const passkey = sqliteTable(
  "passkey",
  {
    id: text("id").primaryKey(),
    name: text("name"),
    publicKey: text("public_key").notNull(),
    userId: cascadeFk("user_id", () => user.id),
    credentialID: text("credential_id").notNull(),
    counter: integer("counter").notNull(),
    deviceType: text("device_type").notNull(),
    backedUp: integer("backed_up", { mode: "boolean" }).notNull(),
    transports: text("transports"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }),
    aaguid: text("aaguid"),
  },
  (t) => [
    index("passkey_user_id_idx").on(t.userId),
    index("passkey_credential_id_idx").on(t.credentialID),
  ],
);

// An assistant outside Foxing a reader connected (domain/connections.ts). Its key is kept as a hash.
export const connections = sqliteTable(
  "connections",
  {
    id: idPk(),
    userId: cascadeFk("user_id", () => user.id),
    app: text("app").notNull(), // enums.ts connectionApp, or "mcp" for an app that signed in at foxing.app/mcp
    name: text("name"), // what that app calls itself
    canWrite: bool("can_write").notNull().default(true),
    keyHash: text("key_hash").notNull().unique(),
    lastUsedAt: ts("last_used_at"),
    createdAt: createdAt(),
  },
  (t) => [index("connections_user_idx").on(t.userId)],
);

// The sign-in event log (site-runtime ./sign-in `eventsDb`), site-runtime's own Drizzle mirror of
// AUTH_EVENTS_SQL. Settings' security history, /health's spike check and the new-device and
// recovery notices read it; the daily cron prunes it (pruneAuthEvents).
export { authEvents } from "@dustinedwards/site-runtime/drizzle";
