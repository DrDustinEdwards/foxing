// A meeting's video room. The page is loaded whole (never by a client-side move from another page), since the camera, the microphone
// and the video service are allowed by this page's headers alone: lib/video-room.server.ts and workers/security-headers.ts.
import { videoRooms } from "@foxing/core";
import { VideoRoom } from "~/components/video/video-room";
import { PageShell } from "~/components/page-shell";
import { Container } from "~/components/ui";
import { gated, seatViewer } from "~/lib/read-talk.server";
import { noindexPageMeta } from "~/lib/seo";
import { ROOM_PAGE_HEADERS } from "~/lib/video-room.server";
import type { Route } from "./+types/read-room";
import "~/styles/video-room.css";
import { requireOpen } from "~/lib/open.server";

export const headers = () => ROOM_PAGE_HEADERS;

export async function loader({ context, request, params }: Route.LoaderArgs) {
  requireOpen("reads/:slug/meetings/:meetingId/room");
  const { db, viewerId } = await seatViewer(context, request);
  const status = await gated(() => videoRooms.roomStatus(db, viewerId, params.meetingId));
  return { status, viewerId };
}

export function meta({ loaderData }: Route.MetaArgs) {
  return noindexPageMeta(`${loaderData?.status.title ?? "Video room"} | Foxing`);
}

export default function ReadRoom({ loaderData, params }: Route.ComponentProps) {
  return (
    <PageShell>
      <Container className="cap-stack" data-gap="5">
        <VideoRoom
          seed={loaderData.status}
          viewerId={loaderData.viewerId}
          home={`/reads/${params.slug}`}
        />
      </Container>
    </PageShell>
  );
}
