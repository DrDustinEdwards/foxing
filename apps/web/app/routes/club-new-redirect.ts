import { redirect } from "react-router";

/** A club is a read now; old links to "new club" land on "Start a read". */
export function loader() {
  return redirect("/reads/new", 301);
}
