// The error page of every page with the site's header and footer. The two layouts (routes/shell.tsx, routes/private.tsx) export it, not
// root.tsx, so a page without the header, such as the reader, does not load it.
import { ErrorPage, errorTitle } from "capsomer/react/error-page";
import { SITE_NAME } from "~/lib/seo";
import { PageShell } from "./page-shell";
import { TailTip } from "./tail";

export const meta = ({ error }: { error?: unknown }) =>
  error ? [{ title: errorTitle(error, SITE_NAME) }] : [];

export function ErrorBoundary({ error }: { error: unknown }) {
  return (
    <PageShell>
      <ErrorPage
        error={error}
        home="/"
        as="div"
        dev={import.meta.env.DEV}
        hero={(words) => (
          <div className="fx-fox fx-error-hero">
            <h1 className="fx-head" data-size="page">
              {words.title}
            </h1>
            <TailTip />
          </div>
        )}
        actions={
          <a className="cap-btn" href="/books">
            Browse the books
          </a>
        }
      />
    </PageShell>
  );
}
