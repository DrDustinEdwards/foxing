import { ApiError, useMe } from "@foxing/client";
import type { Me } from "@foxing/types";
import type { ReactNode } from "react";
import { FormError } from "~/components/ui";
import { FOXING } from "./site";

/** What only a reader signed in to foxing.app in this browser can do; anyone else is asked to sign in there. */
export function SignedIn({
  ask,
  beside,
  children,
}: {
  ask: string;
  /** Another button already leads the window, so signing in is the second one. */
  beside?: boolean;
  children: (me: Me) => ReactNode;
}) {
  const me = useMe();
  if (me.data) return children(me.data);
  if (me.isPending) return null;
  return me.error instanceof ApiError && me.error.status === 401 ? (
    <div className="cap-stack" data-gap="2" data-align="start">
      <p className="cap-text" data-size="small" data-face="ui">
        {ask}
      </p>
      <a
        className="cap-btn"
        data-variant={beside ? undefined : "primary"}
        href={`${FOXING}/login`}
        target="_blank"
        rel="noopener"
      >
        Sign in to Foxing
      </a>
    </div>
  ) : (
    <FormError error="Foxing could not be reached. Try again in a moment." />
  );
}
