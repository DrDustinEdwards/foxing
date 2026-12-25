import { HELD_WORDS } from "@foxing/client/held-words";
import { personName } from "@foxing/client/read-words";
import type * as W from "@foxing/types";
import { View } from "react-native";
import { ReportButton } from "@/components/safety/report-button";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Byline } from "@/components/ui/byline";
import { CARD } from "@/components/ui/card";
import { Line } from "@/components/ui/form-parts";
import { SpoilerGate } from "@/components/ui/spoiler-gate";
import { useColors } from "@/constants/colors";
import { Radius } from "@/constants/shape";
import { relativeTime } from "@/lib/relative-time";

export function CommentCard({
  comment,
  replies,
  onReply,
}: {
  comment: W.ReadNote;
  replies: W.ReadNote[];
  /** Left out where the note takes no answers. */
  onReply?: () => void;
}) {
  const colors = useColors();
  return (
    <View className={`${CARD} flex-row p-3 mb-2`} style={{ gap: 10 }}>
      <Avatar profile={comment.author} size={36} />
      <View style={{ flex: 1, gap: 10 }}>
        <Comment comment={comment} />
        {onReply ? <Button quiet label="Reply" onPress={onReply} /> : null}
        {replies.length > 0 ? (
          <View
            style={{
              gap: 8,
              paddingLeft: 12,
              backgroundColor: colors.fill,
              borderRadius: Radius,
              padding: 10,
            }}
          >
            {replies.map((r) => (
              <Comment key={r.id} comment={r} />
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}

function Comment({ comment }: { comment: W.ReadNote }) {
  return (
    <View>
      <Byline
        name={personName(comment.author)}
        meta={relativeTime(comment.createdAt)}
        action={
          <ReportButton person={comment.author} targetType="annotation" targetId={comment.id} />
        }
      />
      <SpoilerGate covers={comment.containsSpoilers} body={comment.body} />
      {comment.held ? <Line tone="dim">{HELD_WORDS}</Line> : null}
    </View>
  );
}
