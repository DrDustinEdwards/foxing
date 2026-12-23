import { notificationPath, useMarkNotificationsRead, useNotificationPages } from "@foxing/client";
import { Link } from "capsomer/react/link";
import { Time } from "capsomer/react/time";
import { views } from "@foxing/core";
import { PageShell } from "~/components/page-shell";
import { Container, EmptyState, FormError, PageHeader, ShowMore } from "~/components/ui";
import { requireProfile } from "~/lib/profile.server";
import type { Route } from "./+types/notifications";
import { noindexPageMeta } from "~/lib/seo";

export function meta() {
  return noindexPageMeta("Notifications | Foxing");
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db, user } = await requireProfile(context, request);
  return views.notifications(db, user.id);
}

export default function Notifications({ loaderData }: Route.ComponentProps) {
  const list = useNotificationPages(loaderData);
  const pages = list.data?.pages ?? [loaderData];
  const notifications = pages.flatMap((p) => p.notifications);
  const { unread } = pages[0];
  const markRead = useMarkNotificationsRead();
  const { pending, error } = markRead;

  return (
    <PageShell>
      <Container>
        <PageHeader
          title="Notifications"
          actions={
            unread > 0 ? (
              <button
                type="button"
                onClick={() => markRead.fire()}
                disabled={pending}
                className="cap-btn cap-keep"
              >
                {pending ? "Marking..." : "Mark all read"}
              </button>
            ) : null
          }
        />
        <div className="cap-stack" data-gap="5">
          <FormError error={error} />
          {notifications.length === 0 ? (
            <EmptyState title="No notifications yet." />
          ) : (
            <ul className="cap-stack" data-gap="3">
              {notifications.map((n) => (
                <li key={n.id} className="items-start cap-card fx-notifications-card">
                  <span
                    aria-hidden="true"
                    className={n.isRead ? "fx-dot" : "fx-dot fx-dot-unread"}
                  />
                  <div className="cap-stack cap-shrink" data-gap="2">
                    <p
                      className="cap-text"
                      data-size="small"
                      data-tone="ink"
                      data-weight="strong"
                      data-face="ui"
                    >
                      {notificationPath(n.data) ? (
                        <Link to={notificationPath(n.data) ?? ""} className="hover-accent">
                          {n.title}
                        </Link>
                      ) : (
                        n.title
                      )}
                    </p>
                    {n.body ? <p className="fx-notifications-text-2">{n.body}</p> : null}
                    <p className="fx-notifications-text-3">
                      <Time at={n.createdAt} format="exact" />
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <ShowMore list={list} />
        </div>
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
