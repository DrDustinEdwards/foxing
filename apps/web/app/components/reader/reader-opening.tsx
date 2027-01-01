import { CoverImage } from "~/components/cover-image";

/** What the reading area shows while a book opens: its own cover and name, so the screen is never blank. */
export function ReaderOpening({ title, coverUrl }: { title: string; coverUrl: string | null }) {
  return (
    <div className="fx-reader-view-grid" role="status">
      <div className="cap-stack fx-reader-opening" data-gap="3" data-align="center">
        <CoverImage src={coverUrl} alt="" fallbackLabel={title} sizes="160px" eager />
        <strong className="fx-book-title">{title}</strong>
        <span>Opening book...</span>
      </div>
    </div>
  );
}
