// Shared admin write helpers: every mutation is an /api/v1/admin call from the browser whose button is disabled while it runs and whose error is role=alert; no admin write may fail silently.
import { OFFLINE_MESSAGE } from "@foxing/client";
import { formatDate } from "capsomer/behavior/time";
import { pageHref } from "capsomer/behavior/pagination";
import { useState } from "react";
import { useLocation } from "react-router";
import { Pager } from "~/components/pager";
import { AdminCard } from "./admin-shell";

type Result = { ok: boolean; status: number; body: unknown };

export async function adminFetch(
  path: string,
  init?: { method?: string; body?: unknown },
): Promise<Result> {
  const res = await fetch(`/api/v1/admin${path}`, {
    method: init?.method ?? "POST",
    headers: init?.body !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  const body = await res.json().catch(() => undefined);
  // A success nobody can read is not one to count: the change may or may not have been made.
  if (res.ok && body === undefined) {
    const detail = "The answer could not be read. Reload to see whether it was done.";
    return { ok: false, status: res.status, body: { detail } };
  }
  return { ok: res.ok, status: res.status, body };
}

export function messageFrom(result: Result, fallback: string): string {
  const b = result.body as { detail?: string } | null;
  return b?.detail ?? `${fallback} (${result.status}).`;
}

export function useAdminAction(opts?: { onDone?: () => void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(
    path: string,
    init: { method?: string; body?: unknown } | undefined,
    fallback: string,
  ): Promise<Result | null> {
    setPending(true);
    setError(null);
    const result = await adminFetch(path, init).catch(() => null);
    setPending(false);
    if (!result?.ok) {
      setError(result ? messageFrom(result, fallback) : OFFLINE_MESSAGE);
      return null;
    }
    opts?.onDone?.();
    return result;
  }

  return { pending, error, setError, run };
}

/** An admin's date and time, in UTC and saying so. */
export const adminTime = (at: Date | number | null) =>
  formatDate(at, { style: "medium", time: true, zoneName: true });

/** The rows of an admin page (adminPage), the words when there are none, and the way to the next page. */
export function AdminList<T>({
  list: { rows, page = 1, hasNext = false },
  title,
  empty,
  children,
}: {
  list: { rows: T[]; page?: number; hasNext?: boolean };
  title?: string;
  empty: string;
  children: (row: T) => React.ReactNode;
}) {
  const { pathname, search } = useLocation();
  return (
    <AdminCard title={title}>
      {rows.length === 0 ? (
        <p className="cap-text" data-size="small" data-tone="dim" data-face="ui">
          {empty}
        </p>
      ) : (
        <ul className="divided">{rows.map(children)}</ul>
      )}
      <Pager
        page={page}
        pageCount={0}
        hasNext={hasNext}
        hrefFor={(to) => pageHref(pathname, new URLSearchParams(search), to)}
      />
    </AdminCard>
  );
}

export function AdminSearch({ q, label }: { q: string; label: string }) {
  return (
    <AdminCard>
      <form method="get" className="cap-cluster" data-gap="3">
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder={label}
          aria-label={label}
          className={adminInputClass}
        />
        <AdminButton variant="primary" type="submit">
          Search
        </AdminButton>
      </form>
    </AdminCard>
  );
}

export function AdminField({
  label,
  onChange,
  rows,
  ...props
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  type?: string;
  placeholder?: string;
  maxLength?: number;
}) {
  return (
    <label className="cap-field">
      <span className="fx-label">{label}</span>
      {rows ? (
        <textarea
          {...props}
          rows={rows}
          onChange={(e) => onChange(e.target.value)}
          className={adminInputClass}
        />
      ) : (
        <input {...props} onChange={(e) => onChange(e.target.value)} className={adminInputClass} />
      )}
    </label>
  );
}

export function AdminRow({
  title,
  meta,
  metaSize = "small",
  actions,
  children,
}: {
  title: React.ReactNode;
  meta: React.ReactNode;
  metaSize?: "small" | "tiny";
  actions: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <li className="cap-stack py-3" data-gap="4">
      <div className="cap-spread" data-gap="4" data-align="center">
        <div className="cap-shrink">
          <p
            className="cap-text"
            data-size="small"
            data-tone="ink"
            data-weight="strong"
            data-face="ui"
          >
            {title}
          </p>
          <p
            className="cap-text cap-clamp"
            data-size={metaSize}
            data-tone="dim"
            data-face="ui"
            data-lines="1"
          >
            {meta}
          </p>
        </div>
        <div className="cap-cluster cap-keep" data-gap="3">
          {actions}
        </div>
      </div>
      {children}
    </li>
  );
}

const adminInputClass = "cap-input fx-input-ground";

export function AdminButton({
  children,
  pending,
  variant = "default",
  disabled,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  pending?: boolean;
  variant?: "default" | "primary" | "danger";
}) {
  return (
    <button
      type="button"
      className="cap-btn"
      data-variant={variant === "default" ? undefined : variant}
      {...props}
      disabled={pending || disabled}
    >
      {children}
    </button>
  );
}
