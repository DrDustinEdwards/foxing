import { PRIVATE_PAGE_HEADERS } from "@dustinedwards/site-runtime/edge-cache";
import { Outlet } from "react-router";

// no-transform keeps Cloudflare's Web Analytics beacon out of private pages, and the Worker compresses them itself (PRIVATE_PAGE_HEADERS).
export const headers = () => PRIVATE_PAGE_HEADERS;
// root.tsx reads this to leave the Web Analytics beacon and the Search for Agents lines off the page.
export const handle = { privatePage: true };

export { ErrorBoundary, meta } from "~/components/route-error";

export default function PrivatePages() {
  return <Outlet />;
}
