/**
 * The selected books that bulk Remove may take off the shelves. A book the reader added has a file with it, which only "Remove
 * upload" deletes: taken off here, it would be out of reach.
 */
export function bulkRemovable<T extends { bookId: string; fileStatus?: string | null }>(
  books: T[],
  selected: ReadonlySet<string>,
): T[] {
  return books.filter((b) => selected.has(b.bookId) && !b.fileStatus);
}
