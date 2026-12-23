import { useReadTogether, useStartTogether } from "@foxing/client/book-clubs";
import { togetherWords } from "@foxing/client/talk-words";
import { Link } from "capsomer/react/link";
import { useNavigate } from "react-router";
import { FormError } from "~/components/ui";

/**
 * On a book's page, for a signed-in reader: the others who started the book this week, and one button to read it with them. It shows
 * only once two others have started it, or a read of the week is already open. Loaded on its own, so the page itself stays light.
 */
export default function ReadTogether({ bookId }: { bookId: string }) {
  const week = useReadTogether(bookId).data;
  const start = useStartTogether();
  const navigate = useNavigate();
  if (!week || (week.started < 2 && !week.read)) return null;
  const { read } = week;

  if (read && week.mine) {
    return (
      <p className="cap-text" data-size="small" data-face="ui">
        You are reading this with others in{" "}
        <Link to={`/reads/${read.slug ?? read.id}`}>{read.title}</Link>.
      </p>
    );
  }
  return (
    <div className="cap-stack" data-gap="3">
      <p className="cap-text" data-size="small" data-face="ui">
        {togetherWords(week)}
      </p>
      <button
        type="button"
        className="cap-btn"
        disabled={start.pending}
        onClick={() =>
          void start
            .run({ bookId, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone })
            .then((made) => made && navigate(`/reads/${made.slug ?? made.id}`))
        }
      >
        Read together
      </button>
      <FormError error={start.error} />
    </div>
  );
}
