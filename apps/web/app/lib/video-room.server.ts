// The room page's own headers. Everywhere else Foxing's Permissions-Policy refuses the camera and the microphone to every page;
// this one page may ask for them. A header a route sets is kept by workers/security-headers.ts (it overwrites none).
import { PRIVATE_PAGE_HEADERS } from "@dustinedwards/site-runtime/edge-cache";
import { permissionsAllowingSelf } from "@dustinedwards/site-runtime/sites";

export const ROOM_PAGE_HEADERS = {
  ...PRIVATE_PAGE_HEADERS,
  "Permissions-Policy": permissionsAllowingSelf(
    "publickey-credentials-get",
    "camera",
    "microphone",
  ),
};
