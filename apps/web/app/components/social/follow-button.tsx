import { signInHref } from "@dustinedwards/site-runtime/sign-in-path";
import { useFollow } from "@foxing/client";
import { useLocation } from "react-router";
import { Button, FormError } from "~/components/ui";

export function FollowButton({
  userId,
  following,
  signedIn,
}: {
  userId: string;
  following: boolean;
  signedIn: boolean;
}) {
  const { fire, error, pending } = useFollow();
  const { pathname } = useLocation();

  if (!signedIn) {
    return (
      <Button to={signInHref(pathname)} variant="secondary">
        Sign in to follow
      </Button>
    );
  }

  return (
    <div className="cap-stack" data-gap="3" data-align="start">
      <button
        type="button"
        onClick={() => fire({ userId, on: !following })}
        disabled={pending}
        className="cap-btn"
        data-variant={following ? undefined : "primary"}
      >
        {following ? "Following" : "Follow"}
      </button>
      <FormError error={error} />
    </div>
  );
}
