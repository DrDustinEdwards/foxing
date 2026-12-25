import type { ReportTarget } from "@foxing/types";
import { DotsThree } from "phosphor-react-native";
import { useState } from "react";
import { Pressable } from "react-native";
import { useColors } from "@/constants/colors";
import { authClient } from "@/lib/api";
import { ReportSheet, type Writer } from "./report-sheet";
import { personName } from "@foxing/client/read-words";

/** Opens Report and Block for another reader's writing. Shows nothing on your own, or when signed out. */
export function ReportButton({
  person,
  targetType,
  targetId,
  onBlocked,
}: {
  person: Writer | null;
  targetType: ReportTarget;
  targetId: string;
  onBlocked?: () => void;
}) {
  const colors = useColors();
  const viewerId = authClient.useSession().data?.user.id;
  // null until first opened, so a long thread does not mount a sheet for every post.
  const [open, setOpen] = useState<boolean | null>(null);
  if (!viewerId || !person || person.id === viewerId) return null;
  const name = personName(person, "this reader");

  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Report or block ${name}`}
        onPress={() => setOpen(true)}
        // Its own 44 square, so it never shares a touch with the button beside it.
        className="w-11 h-11 items-center justify-center"
      >
        <DotsThree color={colors.textSecondary} size={20} />
      </Pressable>
      {open === null ? null : (
        <ReportSheet
          visible={open}
          person={person}
          targetType={targetType}
          targetId={targetId}
          onClose={() => setOpen(false)}
          onBlocked={onBlocked}
        />
      )}
    </>
  );
}
