import { Link } from "capsomer/react/link";
import "~/styles/journal.css";

export function JournalCard({
  to,
  label,
  title,
  excerpt,
  minutes,
  heading: Heading = "h3",
}: {
  to: string;
  label?: string | null;
  title: string;
  excerpt?: string | null;
  minutes?: number | null;
  heading?: "h2" | "h3";
}) {
  return (
    <Link to={to}>
      <div className="cap-card cap-stack fx-journal-tag-card" data-gap="5">
        {label ? <span className="group-label">{label}</span> : null}
        <Heading className="fx-journal-tag-title">{title}</Heading>
        {excerpt ? (
          <p className="cap-clamp cap-muted" data-lines="3">
            {excerpt}
          </p>
        ) : null}
        {minutes ? <p className="fx-small-dim">{minutes} min read</p> : null}
      </div>
    </Link>
  );
}
