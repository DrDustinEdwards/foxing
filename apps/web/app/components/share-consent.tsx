// The one-time yes before a reader's first shared writing is read by the automated check, opened by the API client (root.tsx).
import { SHARE_CONSENT } from "@foxing/client/sharing";
import {
  Dialog,
  DialogBody,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "capsomer/react/dialog";

export type Asking = { privately: boolean; answer: (agreed: boolean) => void };

/** Closing it any other way is a no: nothing goes to the check. */
export default function ShareConsent({ privately, answer }: Asking) {
  return (
    <Dialog open onOpenChange={() => answer(false)} size="sm" alert closeButton={false}>
      <DialogHeader>
        <DialogTitle>{SHARE_CONSENT.title}</DialogTitle>
      </DialogHeader>
      <DialogBody>
        <DialogDescription>{SHARE_CONSENT.body}</DialogDescription>
      </DialogBody>
      <DialogFooter>
        <button type="button" className="cap-btn" onClick={() => answer(false)}>
          {SHARE_CONSENT.refuse(privately)}
        </button>
        <button
          type="button"
          className="cap-btn"
          data-variant="primary"
          onClick={() => answer(true)}
        >
          {SHARE_CONSENT.agree}
        </button>
      </DialogFooter>
    </Dialog>
  );
}
