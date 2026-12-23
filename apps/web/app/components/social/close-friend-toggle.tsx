import { useCloseFriend } from "@foxing/client";
import { FormError } from "~/components/ui";

export function CloseFriendToggle({
  userId,
  name,
  isClose,
  onChange,
}: {
  userId: string;
  name: string;
  isClose: boolean;
  onChange?: () => void;
}) {
  const { run, error, pending } = useCloseFriend();

  return (
    <div className="items-end fx-close-friend-toggle-label">
      <button
        type="button"
        onClick={() => void run({ userId, on: !isClose }).then((done) => done && onChange?.())}
        disabled={pending}
        aria-pressed={isClose}
        className="cap-chip"
      >
        Close friend<span className="cap-sr-only">: {name}</span>
      </button>
      <FormError error={error} />
    </div>
  );
}
