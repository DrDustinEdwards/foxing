/** Where Foxing is: foxing.app, or a local copy in a development build (scripts/build-extension.mjs). */
export const FOXING: string = import.meta.env.VITE_FOXING_ORIGIN ?? "https://foxing.app";

/** The stores whose book pages get a tag, once the reader turns tags on. */
export const TAG_HOSTS = ["www.amazon.com", "www.goodreads.com", "bookshop.org"];

/** Those stores as Chrome names them when it asks the reader. The manifest's `optional_host_permissions` is the same list. */
export const TAG_SITES = TAG_HOSTS.map((host) => `https://${host}/*`);
