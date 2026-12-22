import { notificationPath, useMarkNotificationsRead, useNotifications } from "@foxing/client";
import { Link } from "capsomer/react/link";
import { createDb, views } from "@foxing/core";
import { dateFormat } from "enarratio";
import { PageShell } from "~/components/page-shell";
import { Container, EmptyState, PageHeader } from "~/components/ui";
import { cloudflareContext } from "~/context";
import { requireProfile } from "~/lib/profile.server";
import type { Route } from "./+types/notifications";
import { noindexPageMeta } from "~/lib/seo";

export function meta() {
  return noindexPageMeta("Notifications | Foxing");
}

export async function loader({ context, request }: Route.LoaderArgs) {
  const { env } = context.get(cloudflareContext);
  const { user } = await requireProfile(env, request);
  return views.notifications(createDb(env.DB), user.id);
}

const formatDate = dateFormat({ time: true });

export default function Notifications({ loaderData }: Route.ComponentProps) {
  const { notifications, unread } = useNotifications(loaderData).data;
  const markRead = useMarkNotificationsRead();
  const { pending, error } = markRead;
  const markAllRead = () => markRead.fire();

  return (
    <PageShell>
      <Container>
        <PageHeader
          title="Notifications"
          actions={
            unread > 0 ? (
              <button
                type="button"
                onClick={markAllRead}
                disabled={pending}
                className="cap-btn cap-keep"
              >
                {pending ? "Marking..." : "Mark all read"}
              </button>
            ) : null
          }
        />
        <div className="cap-stack" data-gap="5">
          {error ? (
            <p className="fx-notifications-text" role="alert">
              {error}
            </p>
          ) : null}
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
                    <p className="fx-notifications-text-3">{formatDate(new Date(n.createdAt))}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Container>
    </PageShell>
  );
}

export const handle = { hydrate: true };
