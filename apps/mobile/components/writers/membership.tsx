// What a visitor does on a writer's page: become a member or stop, support the writer, and share an email as a follower.
import { personName } from "@foxing/client/read-words";
import { isMember, MEMBERSHIP_WORDS, useShareEmail } from "@foxing/client/writers";
import type { MySeat, ReadPrice, WriterPage } from "@foxing/types";
import { useState } from "react";
import { Linking, View } from "react-native";
import { GiveAmount } from "@/components/clubs/give-section";
import { Join } from "@/components/reads/join";
import { Check, Heading, Line, Problem } from "@/components/ui/form-parts";
import { Leave } from "@/components/reads/members";
import { AdultStep, SeatPayment } from "@/components/reads/pay";
import { Button } from "@/components/ui/button";
import { storeSells, usePriceLine, useSeatLink } from "@/lib/store";

/** The page stays as it was, without the membership: it is asked for again after either way out. */
const stay = () => {};

function Member({
  id,
  seat,
  price,
  url,
}: {
  id: string;
  seat: MySeat;
  price: ReadPrice | null;
  url: string;
}) {
  const seatLink = useSeatLink();
  return (
    <>
      <Line size={14}>You are a member.</Line>
      {seat.status === "past_due" ? (
        <Line tone="crit">
          Your last payment for your membership did not go through. You are still a member while it
          is tried again.
        </Line>
      ) : null}
      {seat.status === "past_due" && seat.order?.provider === "stripe" && seatLink ? (
        <Button label="Update your card on foxing.app" onPress={() => void Linking.openURL(url)} />
      ) : null}
      {seat.order ? (
        <SeatPayment order={seat.order} price={price} onLeft={stay} />
      ) : (
        <Leave readId={id} label="Leave" order={null} price={null} onLeft={stay} />
      )}
    </>
  );
}

/** Nothing where there is no membership to have, or none that can be had on this phone. `url` is the page on the website. */
export function Membership({ page, url }: { page: WriterPage; url: string }) {
  const line = usePriceLine()(page.price);
  const { seat } = page.viewer;
  const member = seat && isMember(page);
  if (!member && (!page.price || line === null)) return null;
  return (
    <View style={{ gap: 10 }}>
      <Heading>Membership</Heading>
      {member ? (
        <Member id={page.id} seat={seat} price={page.price} url={url} />
      ) : (
        <>
          <Line size={14}>
            {MEMBERSHIP_WORDS.what} {line}.
          </Line>
          <Join
            id={page.id}
            what="writer"
            url={url}
            price={page.price}
            adultsOnly={page.adultsOnly}
            canJoin={page.isOpen}
            full={false}
            memberApproval={false}
            seat={seat}
          />
        </>
      )}
    </View>
  );
}

/** A one-time payment to the writer, for a member or anyone else. It buys nothing. */
export function Support({ page, url }: { page: WriterPage; url: string }) {
  const seatLink = useSeatLink();
  if (!page.takesSupport || !(storeSells || seatLink)) return null;
  const name = personName(page.writer);
  return (
    <View style={{ gap: 10 }}>
      <Heading>{`Support ${name}`}</Heading>
      {storeSells ? (
        <GiveAmount readId={page.id} to={name} />
      ) : (
        <Button label="Give on foxing.app" onPress={() => void Linking.openURL(url)} />
      )}
    </View>
  );
}

/** A follower's email is the writer's only when the follower ticks this, and they must be 18. */
export function ShareEmail({ page }: { page: WriterPage }) {
  const share = useShareEmail();
  const [asking, setAsking] = useState(false);
  const send = (shareEmail: boolean) => void share.run({ writerId: page.writer.id, shareEmail });
  if (asking && !page.viewer.adult)
    return (
      <AdultStep
        words="Sharing your email"
        onDone={() => {
          setAsking(false);
          send(true);
        }}
      />
    );
  return (
    <>
      <Check
        label={`Share my email with ${personName(page.writer)}, who can then write to me outside Foxing`}
        on={page.viewer.sharesEmail}
        disabled={share.pending}
        onChange={(on) => (page.viewer.adult ? send(on) : setAsking(true))}
      />
      <Problem error={share.error} />
    </>
  );
}
