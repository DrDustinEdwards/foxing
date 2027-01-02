import type { ReactNode } from "react";
import { FeatureList } from "~/components/guide-page";
import { NoteSample } from "~/components/note-demo";

/** What a club or a read is, for someone who has not been in one here: the lines, and a page of a shared book beside them. */
export function HowBox({
  title,
  items,
  children,
}: {
  title: string;
  items: string[];
  children: ReactNode;
}) {
  return (
    <section className="fx-clubs-how">
      <div className="cap-stack" data-gap="5">
        <h2 className="fx-head" data-size="block">
          {title}
        </h2>
        <FeatureList items={items} />
        <div className="cap-cluster" data-gap="3">
          {children}
        </div>
      </div>
      <div inert>
        <NoteSample ahead />
      </div>
    </section>
  );
}
