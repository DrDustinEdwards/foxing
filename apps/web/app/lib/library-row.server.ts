import { catalogRepo, type Db } from "@foxing/core";
import { shelfBooks } from "~/components/cover-shelf";

/** The featured books (admin, Books), turned a step each day so the row opens on a different one. `skip` starts a second page's row further round. */
export async function featuredRow(db: Db, skip = 0) {
  const picks = await catalogRepo.listStaffPicks(db, 24);
  const turn = picks.length ? (Math.floor(Date.now() / 86_400_000) + skip) % picks.length : 0;
  return shelfBooks([...picks.slice(turn), ...picks.slice(0, turn)]);
}

/** A row of the library for a page with nothing else to show: the featured books, or a different few of the catalog each day. */
export async function libraryRow(db: Db, skip = 0) {
  const featured = await featuredRow(db, skip);
  if (featured.length >= 6) return featured;
  return shelfBooks(await catalogRepo.listDayBooks(db, Math.floor(Date.now() / 86_400_000), 18));
}
