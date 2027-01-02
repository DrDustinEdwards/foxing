import type { ImageAttributes } from "@dustinedwards/site-runtime/image";
import { catalogRepo } from "@foxing/core";
import { Link } from "capsomer/react/link";
import { pageHref, parsePage } from "capsomer/behavior/pagination";
import { PageShell } from "~/components/page-shell";
import { Pager } from "~/components/pager";
import { Picture } from "capsomer/react/picture";
import { CoverImage, CoverPicture } from "~/components/cover-image";
import { Container, EmptyState, PageHeader } from "~/components/ui";
import { pictureProps } from "@dustinedwards/site-runtime/image";
import { formatDate } from "capsomer/behavior/time";
import { journalCovers } from "~/lib/journal-images.server";
import { listingPageHeaders, loaderBase } from "~/lib/loader.server";
import { jsonLd } from "@drdustinedwards/site-helpers/schema";
import { buildMeta, journalLd } from "~/lib/seo";
import type { Route } from "./+types/journal";
import "~/styles/journal.css";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db } = loaderBase(context, request);
  const page = parsePage(new URL(request.url).searchParams.get("page"));
  const result = await catalogRepo.listPublishedPosts(db, { page, pageSize: PER_PAGE });
  const covers = await journalCovers(
    db,
    result.posts.map((p) => p.coverImageUrl),
  );
  const books = await catalogRepo.postBooks(
    db,
    result.posts.filter((p) => !p.coverImageUrl).map((p) => p.slug),
  );
  return { result, covers: Object.fromEntries(covers), books: Object.fromEntries(books) };
}

export const headers = listingPageHeaders;

/** One story set large over ten in two columns, so the list ends on a full row. */
const PER_PAGE = 11;

const JOURNAL_DESCRIPTION =
  "Essays and close readings from Foxing: what the great books mean and why they endure.";

export function meta({ loaderData, location }: Route.MetaArgs) {
  return [
    ...buildMeta({
      title: "The Journal",
      description: JOURNAL_DESCRIPTION,
      pathname: location.pathname,
      page: loaderData?.result.page,
      pageType: "CollectionPage",
    }),
    jsonLd(journalLd(JOURNAL_DESCRIPTION)),
    { tagName: "link", rel: "alternate", type: "application/rss+xml", href: "/journal/rss.xml" },
  ];
}

export default function Journal({ loaderData }: Route.ComponentProps) {
  const { result, covers, books } = loaderData;
  const [lead, ...rest] = result.posts;

  return (
    <PageShell>
      <Container>
        <PageHeader title="The Journal">
          <p>
            <Link
              to="/journal/archive"
              className="cap-text link fx-journal-all"
              data-size="small"
              data-face="ui"
            >
              All articles
            </Link>
          </p>
        </PageHeader>

        <div className="cap-stack" data-gap="8">
          {lead ? (
            <>
              <Story
                post={lead}
                lead
                cover={covers[lead.coverImageUrl ?? ""]}
                book={books[lead.slug]}
              />
              {rest.length > 0 ? (
                <ol className="fx-journal-list">
                  {rest.map((p) => (
                    <li key={p.slug}>
                      <Story post={p} cover={covers[p.coverImageUrl ?? ""]} book={books[p.slug]} />
                    </li>
                  ))}
                </ol>
              ) : null}
            </>
          ) : (
            <EmptyState title="Nothing published yet" />
          )}
          <Pager
            page={result.page}
            pageCount={result.pageCount}
            hrefFor={(n) => pageHref("/journal", {}, n)}
            prevLabel="Newer"
            nextLabel="Older"
            label="Journal pages"
          />
        </div>
      </Container>
    </PageShell>
  );
}

type Data = Route.ComponentProps["loaderData"];
type Post = Data["result"]["posts"][number];

/** One story: its own picture, or the painting on the book it is about, beside its title and first lines. The lead is the same story set large. */
function Story({
  post,
  lead,
  cover,
  book,
}: {
  post: Post;
  lead?: boolean;
  cover?: ImageAttributes;
  book?: Data["books"][string];
}) {
  const Title = lead ? "h2" : "h3";
  const date = formatDate(post.publishedAt);
  return (
    <Link to={`/journal/${post.slug}`} className="fx-journal-story" data-lead={lead || undefined}>
      {cover ? (
        <Picture
          picture={pictureProps(
            {
              ...cover,
              sizes: lead ? "(min-width: 48rem) 18rem, 100vw" : "(min-width: 48rem) 6.5rem, 4.5rem",
            },
            { alt: post.coverImageAlt ?? "", priority: lead, focus: post.coverFocus },
          )}
        />
      ) : book ? (
        <CoverPicture
          src={book.coverUrl}
          alt=""
          use={lead ? "cover" : "coverThumb"}
          sizes={lead ? "(min-width: 48rem) 18rem, 100vw" : "(min-width: 48rem) 6.5rem, 4.5rem"}
          priority={lead}
        />
      ) : (
        <CoverImage src={null} alt="" fallbackLabel="The Journal" use="coverThumb" />
      )}
      <div>
        <Title>{post.title}</Title>
        {post.excerpt ? <p>{post.excerpt}</p> : null}
        {date ? <small>{date}</small> : null}
      </div>
    </Link>
  );
}
