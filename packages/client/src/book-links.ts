/** An upload (`u_`) or a release (`r_`) has no public page: a link to one opens it in the reader. */
export const opensInReader = (slug: string) => /^[ur]_/.test(slug);
