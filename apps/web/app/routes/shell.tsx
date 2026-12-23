import { Outlet } from "react-router";

export { ErrorBoundary, meta } from "~/components/route-error";

/** The public pages: they share the error page, and nothing else. */
export default function PublicPages() {
  return <Outlet />;
}
