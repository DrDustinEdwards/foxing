// The one rule for a link Foxing stores and later puts in an href: an absolute http(s) URL, never javascript: or data:, at most
// `max` characters. A picture is never taken as an address: a phone would load it from whatever host was named, for every reader who
// sees it. Pictures are files Foxing stores.
import { z } from "zod";

export const webUrl = (max = 2000) => z.url({ protocol: /^https?$/ }).max(max);
