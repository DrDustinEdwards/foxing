// The account panel of Capsomer's site header for a signed-in reader; icons are Capsomer's, and those it lacks pass their own path.
import { plural } from "@drdustinedwards/site-helpers/text";
import type { HeaderAccount } from "capsomer/react/site-header";
import {
  Icon,
  iconAward,
  iconBook,
  iconFolder,
  iconGoals,
  iconSettings,
  iconShield,
  iconStats,
} from "capsomer/react/icons";
import { linkOpen } from "@foxing/client/not-open";
import { Link } from "capsomer/react/link";
import type { NavUser } from "~/lib/nav.server";
import { COLLECTION_LINKS, READING_LINKS, VOCABULARY_LINKS } from "~/lib/record-links";
import { Avatar, avatarInitials, noun } from "../ui";

const OWN = {
  profile: "M12 5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7zM5.5 19.5a6.5 6.5 0 0 1 13 0",
  write: "M4 20l1-4L16 5l3 3L8 19zM14 7l3 3",
  signout:
    "M14 7V5a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2v-2M10 12h10M17 9l3 3-3 3",
};
const READING_ICONS: Record<(typeof READING_LINKS)[number]["to"], string> = {
  "/stats": iconStats,
  "/goals": iconGoals,
  "/year": iconAward,
};
const ADMIN_LINK = { to: "/admin", label: "Admin dashboard" };
const ownLinks = (user: NavUser) => [
  { to: `/u/${user.username}`, label: "Profile", icon: OWN.profile },
  { to: "/settings", label: "Settings", icon: iconSettings },
];
const ME_LINK = { to: "/me", label: "Me" };
const PEOPLE_LINKS = [
  { to: "/feed", label: "Friends" },
  { to: "/reads", label: "Reads" },
];
const WRITER_LINKS = [
  { to: "/write", label: "Your books" },
  { to: "/write/page", label: "Your page" },
].filter((l) => linkOpen(l.to));

function MenuLink({
  to,
  label,
  sublabel,
  icon,
}: {
  to: string;
  label: string;
  sublabel?: string;
  icon: string;
}) {
  return (
    <Link to={to} className="fx-acct-link">
      <span className="fx-acct-icon">
        <Icon d={icon} />
      </span>
      <span className="cap-shrink cap-grow">
        <span className="fx-acct-label">{label}</span>
        {sublabel ? <span className="fx-acct-sub">{sublabel}</span> : null}
      </span>
    </Link>
  );
}

function LinksRow({
  label,
  icon,
  links,
}: {
  label: string;
  icon: string;
  links: { to: string; label: string }[];
}) {
  if (links.length === 0) return null;
  return (
    <div className="fx-acct-row">
      <span className="fx-acct-icon">
        <Icon d={icon} />
      </span>
      <div className="cap-shrink">
        <span className="fx-acct-label">{label}</span>
        <span className="fx-acct-sub fx-acct-inline">
          {links.map((l, i) => (
            <span key={l.to}>
              {i > 0 ? <span aria-hidden="true">·</span> : null}
              <Link to={l.to}>{l.label}</Link>
            </span>
          ))}
        </span>
      </div>
    </div>
  );
}

function FooterAction({
  icon,
  label,
  to,
  onClick,
  danger,
  disabled,
}: {
  icon: string;
  label: string;
  to?: string;
  onClick?: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  const inner = (
    <>
      <Icon d={icon} />
      <span>{label}</span>
    </>
  );
  if (to) {
    return (
      <Link to={to} className="fx-acct-foot">
        {inner}
      </Link>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="fx-acct-foot"
      data-tone={danger ? "crit" : undefined}
      data-panel-close=""
    >
      {inner}
    </button>
  );
}

export function headerAccount(
  user: NavUser,
  signingOut: boolean,
  onSignOut: () => void,
): HeaderAccount {
  return {
    name: user.displayName,
    initials: avatarInitials(user.displayName),
    avatar: user.avatarUrl ?? undefined,
    detail: `@${user.username}`,
    onSignOut,
    signOutDisabled: signingOut,
    groups: [
      {
        links: [
          ME_LINK,
          ...READING_LINKS,
          ...VOCABULARY_LINKS,
          ...COLLECTION_LINKS,
          ...WRITER_LINKS,
          ...(user.isAdmin ? [ADMIN_LINK] : []),
          { to: "/messages", label: "Messages" },
          ...PEOPLE_LINKS,
          ...ownLinks(user),
        ].map((l) => ({ label: l.label, href: l.to })),
      },
    ],
    panel: <AccountPanel user={user} signingOut={signingOut} onSignOut={onSignOut} />,
  };
}

function AccountPanel({
  user,
  signingOut,
  onSignOut,
}: {
  user: NavUser;
  signingOut: boolean;
  onSignOut: () => void;
}) {
  const stats = [
    {
      label: `${noun(user.stats.booksThisYear, "book")} this year`,
      value: user.stats.booksThisYear,
    },
    { label: "day streak", value: user.stats.dayStreak },
    { label: noun(user.stats.highlights, "highlight"), value: user.stats.highlights },
  ];
  const vocab =
    user.vocabularyToMaster > 0
      ? `${plural(user.vocabularyToMaster, "word")} to master`
      : undefined;

  return (
    <div className="fx-acct">
      <div className="fx-acct-who">
        <Avatar src={user.avatarUrl} name={user.displayName} size="md" />
        <div className="cap-shrink">
          <p
            className="cap-text cap-cluster"
            data-size="small"
            data-tone="ink"
            data-weight="strong"
            data-face="ui"
            data-gap="2"
          >
            <span className="cap-clamp" data-lines="1">
              {user.displayName}
            </span>
            {user.subscriptionTier === "plus" ? <span className="badge">Plus</span> : null}
          </p>
          <p
            className="cap-text cap-clamp"
            data-size="tiny"
            data-tone="dim"
            data-face="mono"
            data-lines="1"
          >
            @{user.username}
          </p>
        </div>
      </div>

      <dl className="fx-acct-stats">
        {stats.map((stat) => (
          <div key={stat.label} className="cap-stack fx-flip" data-gap="1">
            <dt>{stat.label}</dt>
            <dd className="cap-title" data-size="4">
              {stat.value}
            </dd>
          </div>
        ))}
      </dl>

      <div className="fx-acct-group">
        <MenuLink {...ME_LINK} icon={OWN.profile} />
        {READING_LINKS.map((l) => (
          <MenuLink key={l.to} {...l} icon={READING_ICONS[l.to]} />
        ))}
        {VOCABULARY_LINKS.map((l) => (
          <MenuLink key={l.to} {...l} sublabel={vocab} icon={iconBook} />
        ))}
      </div>

      <div className="fx-acct-group">
        <LinksRow label="Collections" icon={iconFolder} links={COLLECTION_LINKS} />
        <LinksRow label="People" icon={OWN.profile} links={PEOPLE_LINKS} />
        <LinksRow label="Writing" icon={OWN.write} links={WRITER_LINKS} />
      </div>

      {user.isAdmin ? (
        <div className="fx-acct-group">
          <MenuLink {...ADMIN_LINK} icon={iconShield} />
        </div>
      ) : null}

      <div className="fx-acct-foots">
        {ownLinks(user).map((l) => (
          <FooterAction key={l.to} {...l} />
        ))}
        <FooterAction
          icon={OWN.signout}
          label={signingOut ? "Signing out..." : "Sign out"}
          onClick={onSignOut}
          danger
          disabled={signingOut}
        />
      </div>
    </div>
  );
}
