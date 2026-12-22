// What a writer states and confirms when they bring their own book to Foxing.
import type { RightsBasis } from "@foxing/types";

export const RIGHTS_BASIS_LABELS: Record<RightsBasis, string> = {
  own_work: "I wrote this and hold the rights",
  licensed: "I have the rights holder's permission (a license)",
  public_domain: "It is in the public domain in the United States",
};

// DRAFT: legal wording awaiting Dustin's yes; do not ship to main without it.
export const RIGHTS_CONFIRMATION_DRAFT =
  "By saving, you confirm that you have the right to share this text with readers on Foxing. " +
  "Foxing may show it to the readers of the reads you lead, and include it in the ebook made from your chapters if you choose to sell one. " +
  "You keep all your rights. You can withdraw the book at any time and publish it anywhere else. " +
  "Foxing may withdraw a book after a rights complaint.";

export const BOOK_LANGUAGES = [
  { value: "en", label: "English" },
  { value: "es", label: "Spanish" },
  { value: "fr", label: "French" },
  { value: "de", label: "German" },
  { value: "it", label: "Italian" },
  { value: "pt", label: "Portuguese" },
];
