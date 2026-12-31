/**
 * Foxing's wordmark: the design system's own drawing (public/brand), never typed. On the page's ground it follows the
 * theme; `white` is the one for the fox field. With no `label` it is decoration beside a link that already names it.
 * `load` says where it stands: `first` for the largest drawing above the fold, `later` for one below it.
 */
export function Wordmark({
  tone = "ground",
  label,
  load,
}: {
  tone?: "ground" | "white";
  label?: string;
  load?: "first" | "later";
}) {
  const img = (file: string, only?: "light" | "dark") => (
    <img
      src={`/brand/wordmark-${file}.svg`}
      alt=""
      width={680}
      height={242}
      data-theme-only={only}
      fetchPriority={load === "first" ? "high" : undefined}
      loading={load === "later" ? "lazy" : undefined}
      decoding={load === "later" ? "async" : undefined}
    />
  );
  return (
    <span
      className="fx-wordmark"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {tone === "white" ? (
        img("white")
      ) : (
        <>
          {img("primary", "light")}
          {img("dark", "dark")}
        </>
      )}
    </span>
  );
}
