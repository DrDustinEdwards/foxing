// Numbers as tiles: a label over each. Apart from the charts beside them, so a page of tiles alone loads no chart code.
import "~/styles/stats.css";

export type Tile = [label: string, value: string];

export function StatTiles({ tiles }: { tiles: Tile[] }) {
  return (
    <dl className="fx-stats-grid">
      {tiles.map(([label, value]) => (
        <div key={label} className="cap-card fx-flip">
          <dt className="fx-small-dim">{label}</dt>
          <dd className="cap-title" data-size="2">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
