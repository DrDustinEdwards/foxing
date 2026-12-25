import { plural } from "@drdustinedwards/site-helpers/text";
import { HELD_WORDS } from "@foxing/client/held-words";
import { ButtonLink, Link } from "capsomer/react/link";
import { cn } from "capsomer/react/hooks";

/** The word under a count on a tile, where the number is drawn apart from it: "hour" under 1, "hours" under 2. */
export const noun = (n: number, one: string) => plural(n, one).replace(/^\S+ /, "");

export function Container({
  children,
  className,
  as: As = "div",
  "data-gap": gap,
}: {
  children: React.ReactNode;
  className?: string;
  as?: React.ElementType;
  "data-gap"?: string;
}) {
  return (
    <As className={cn("fx-wrap", className)} data-gap={gap}>
      {children}
    </As>
  );
}

export function TagPill({ children, to }: { children: React.ReactNode; to?: string }) {
  return to ? (
    <Link to={to} className="fx-tag">
      {children}
    </Link>
  ) : (
    <span className="fx-tag">{children}</span>
  );
}

export function Chip({ children }: { children: React.ReactNode }) {
  return <span className="fx-chip">{children}</span>;
}

export function FilterTab({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active} className="cap-chip">
      {children}
    </button>
  );
}

/** Filters behind a native disclosure, closed so the list they narrow is on the first screen; what is on shows beside its name. */
export function Filters({
  label,
  on,
  children,
}: {
  label: string;
  on: (string | undefined)[];
  children: React.ReactNode;
}) {
  const set = on.filter(Boolean).join(", ");
  return (
    <details className="fx-filters">
      <summary className="fx-summary">
        {label}
        {set ? (
          <span className="cap-text" data-tone="dim" data-size="small">
            {set}
          </span>
        ) : null}
      </summary>
      {children}
    </details>
  );
}

type ButtonProps = {
  children: React.ReactNode;
  to?: string;
  variant?: "primary" | "secondary" | "ghost";
  className?: string;
  type?: "button" | "submit";
};

const BUTTON_VARIANT = { primary: "primary", secondary: undefined, ghost: "quiet" } as const;

export function Button({
  children,
  to,
  variant = "primary",
  className,
  type = "button",
}: ButtonProps) {
  const extra = cn(variant === "ghost" && "fx-btn-ghost", className);
  const v = BUTTON_VARIANT[variant];
  if (to) {
    return (
      <ButtonLink to={to} className={extra || undefined} variant={v}>
        {children}
      </ButtonLink>
    );
  }
  return (
    <button type={type} className={cn("cap-btn", extra)} data-variant={v}>
      {children}
    </button>
  );
}

/** Capsomer's card as one destination: the link wraps the card's <div> (an <article> there leaves the link with no name). */
export function EntityCard({ to, children }: { to: string; children: React.ReactNode }) {
  return (
    <Link to={to}>
      <div className="cap-card fx-entity">{children}</div>
    </Link>
  );
}

export function Breadcrumbs({ trail }: { trail: Array<{ label: string; to?: string }> }) {
  return (
    <nav aria-label="Breadcrumb" className="cap-breadcrumb fx-breadcrumbs">
      <ol className="cap-breadcrumb-list">
        {trail.map((c, i) => (
          <li key={`${c.label}-${c.to ?? "end"}`} className="cap-breadcrumb-item">
            {c.to && i < trail.length - 1 ? (
              <Link to={c.to} className="cap-breadcrumb-link">
                {c.label}
              </Link>
            ) : (
              <span aria-current="page" className="cap-breadcrumb-page">
                {c.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}

export function EmptyState({
  title,
  className,
  children,
}: {
  title: string;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={cn("cap-empty fx-empty", className)} data-kind="nothing-yet">
      <div className="cap-empty-header">
        <p className="cap-empty-title">{title}</p>
      </div>
      {children ? <div className="cap-empty-content">{children}</div> : null}
    </div>
  );
}

export function avatarInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  // By character, not by code unit: a name may start with an emoji.
  const letters =
    parts.length === 1 ? Array.from(parts[0]).slice(0, 2) : parts.map((p) => Array.from(p)[0]);
  return (letters[0] + (letters.length > 1 ? letters.at(-1) : "")).toUpperCase();
}

export function Avatar({
  src,
  name,
  size = "md",
}: {
  src?: string | null;
  name: string;
  size?: "sm" | "md" | "lg";
}) {
  return (
    <span className="cap-avatar fx-avatar" data-fx-size={size} aria-hidden="true">
      <span className="cap-avatar-fallback">{avatarInitials(name)}</span>
      {src ? <img src={src} alt="" className="cap-avatar-image" /> : null}
    </span>
  );
}

export function PageHeader({
  title,
  lede,
  actions,
  children,
}: {
  title: string;
  lede?: string;
  actions?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const heading = (
    <div className="cap-stack" data-gap="5">
      <h1 className="fx-page-title">{title}</h1>
      {lede && (
        <p className="cap-text measure" data-size="lead" data-tone="muted">
          {lede}
        </p>
      )}
      {children}
    </div>
  );
  return (
    <header className="fx-page-head">
      {actions ? (
        <div className="cap-spread" data-gap="5" data-align="end">
          {heading}
          {actions}
        </div>
      ) : (
        heading
      )}
    </header>
  );
}

export function FormError({
  error,
  className,
}: {
  error: string | null | undefined;
  className?: string;
}) {
  if (!error) return null;
  return (
    <p
      className={cn("cap-text", className)}
      data-size="small"
      data-tone="crit"
      data-face="ui"
      role="alert"
    >
      {error}
    </p>
  );
}

/**
 * A line that says what is happening or what just happened. It is always on the page, empty until there is something to say:
 * a live region that arrives with its words already in it is not reliably read out.
 */
export function Status({
  children,
  className,
  ...text
}: {
  children: React.ReactNode;
  className?: string;
  "data-size"?: string;
  "data-tone"?: string;
}) {
  return (
    <p
      className={cn("cap-text fx-status", className)}
      data-size="small"
      data-tone="dim"
      data-face="ui"
      {...text}
      role="status"
    >
      {children}
    </p>
  );
}

/** Under a piece of the reader's own writing that Foxing's check is holding (core domain/screen.ts). Nothing when it is not held. */
export function Waiting({ held }: { held?: boolean }) {
  return held ? (
    <p className="cap-text" data-size="small" data-tone="dim" data-face="ui" role="status">
      {HELD_WORDS}
    </p>
  ) : null;
}

/** The button under a list that loads in pages. A later page that fails says so here and leaves the loaded ones on the screen. */
export function ShowMore({
  list,
}: {
  list: {
    hasNextPage: boolean;
    isFetchingNextPage: boolean;
    isFetchNextPageError: boolean;
    fetchNextPage: () => unknown;
  };
}) {
  if (!list.hasNextPage) return null;
  return (
    <div className="cap-stack" data-gap="2">
      <div>
        <button
          type="button"
          className="cap-btn"
          disabled={list.isFetchingNextPage}
          onClick={() => void list.fetchNextPage()}
        >
          Show more
        </button>
      </div>
      <FormError error={list.isFetchNextPageError ? "The rest did not load. Try again." : null} />
    </div>
  );
}
