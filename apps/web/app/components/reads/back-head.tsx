import { Link } from "capsomer/react/link";
import type { ReactNode } from "react";
import "~/styles/clubs.css";

/** The top of a page inside a club or a read: the way back to it, the page's own title, then what the page says about itself. */
export function BackHead({
  to,
  back,
  title,
  children,
}: {
  to: string;
  back: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="cap-stack" data-gap="4">
      <Link to={to} className="fx-back">
        {back}
      </Link>
      <h1 className="fx-club-thread-title">{title}</h1>
      {children}
    </div>
  );
}
