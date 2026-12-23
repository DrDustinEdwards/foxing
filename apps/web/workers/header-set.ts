// The security header set. site-runtime's site-runtime-headers bin writes public/_headers from the same registry entry,
// with the same TDMRep header, on every build. Foxing's deviations and their reasons are its entry in site-runtime's site registry (./sites,
// `foxing`), but for one its release has not caught up with: the join link's Copy button writes to the clipboard. Prelum's TDMRep header goes beside it, reserving training rights as /ai.txt says.
import { TDM_RESERVATION_HEADERS } from "@drdustinedwards/site-helpers/robots";
import { buildSecurityHeaders } from "@dustinedwards/site-runtime/headers";
import { foxing, permissionsAllowingSelf } from "@dustinedwards/site-runtime/sites";

export const securityHeaders: Readonly<Record<string, string>> = Object.freeze({
  ...buildSecurityHeaders({ site: foxing }),
  "Permissions-Policy": permissionsAllowingSelf("publickey-credentials-get", "clipboard-write"),
  ...TDM_RESERVATION_HEADERS,
});
