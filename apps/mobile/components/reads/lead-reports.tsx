import { useCloseReadReport, useReadReports } from "@foxing/client";
import { TAKE_DOWN_WORDS, reportedWhat } from "@foxing/client/lead";
import { View } from "react-native";
import { Button } from "@/components/ui/button";
import { Line, Problem, ShowMore, confirmAct, whenText } from "./lead-ui";

/** What readers reported in the read, for its leaders to answer. Who reported is never sent to the phone. */
export function LeadReports({ readId }: { readId: string }) {
  const list = useReadReports(readId);
  const close = useCloseReadReport();
  const reports = list.data?.pages.flatMap((p) => p.reports) ?? [];

  return (
    <View style={{ gap: 16 }}>
      <Line tone="dim">
        Readers' reports on what was written in this read. You are not told who reported. To remove
        the person as well, use People.
      </Line>
      {reports.length === 0 ? (
        <Line tone="dim">
          {list.isPending
            ? "Loading..."
            : list.isError
              ? "The reports did not load. Pull down to try again."
              : "No open reports."}
        </Line>
      ) : null}
      {reports.map((r) => (
        <View key={r.id} style={{ gap: 8 }}>
          <Line tone="dim" size={12}>
            {reportedWhat(r)} · {whenText(r.createdAt)}
          </Line>
          <Line>{r.reportedText ?? "Its text was not kept."}</Line>
          <View className="flex-row" style={{ gap: 10 }}>
            <Button
              label="Take it down"
              disabled={close.pending}
              onPress={() =>
                confirmAct({
                  ...TAKE_DOWN_WORDS,
                  destructive: true,
                  perform: () => close.fire({ readId, reportId: r.id, action: "remove" }),
                })
              }
            />
            <Button
              label="Let it stand"
              quiet
              disabled={close.pending}
              onPress={() => close.fire({ readId, reportId: r.id, action: "dismiss" })}
            />
          </View>
        </View>
      ))}
      <ShowMore list={list} />
      <Problem error={close.error} />
    </View>
  );
}
