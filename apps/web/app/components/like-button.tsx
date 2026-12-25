/** Like on a reader's note: one name whether it is on or off (`aria-pressed` says which), and never on one's own. */
export function LikeButton({
  liked,
  count,
  disabled,
  onToggle,
}: {
  liked: boolean;
  count: number;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      className="cap-chip"
      data-size="sm"
      aria-pressed={liked}
      disabled={disabled}
      onClick={onToggle}
    >
      {count > 0 ? `Like · ${count}` : "Like"}
    </button>
  );
}
