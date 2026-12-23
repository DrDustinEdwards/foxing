import { redirectResponse } from "@dustinedwards/site-runtime/http";
import { redirectStatus } from "@dustinedwards/site-runtime/url";
import type { Route } from "./+types/home-redirect";

/** The first screen was /home; old links and bookmarks land on Today. */
export function loader({ request }: Route.LoaderArgs) {
  return redirectResponse(new URL("/today", request.url), redirectStatus(request.method));
}
