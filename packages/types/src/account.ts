import type { BookCard, NextCursor, Visibility } from "./common";
import type { GenreFacet } from "./catalog";
import type { AccountRead, NotificationTarget, ReadProfileFields } from "./services";

export interface MyProfile extends ReadProfileFields {
  id: string;
  username: string;
  displayName: string | null;
  avatarUrl: string | null;
  backdropUrl: string | null;
  bio: string | null;
  favoriteGenres: string[];
  subscriptionTier: "free" | "plus";
  subscriptionStatus: string | null;
  subscriptionPeriodEnd: number | null;
  timezone: string | null;
  visibility: {
    profile?: "public" | "private";
    progress?: "public" | "private";
    defaultAnnotation?: Visibility;
  };
  createdAt: number;
}

export interface OnboardingPage {
  starters: BookCard[];
  genres: GenreFacet[];
}

/** GET /account/clubs: a read or club the person leads, and what deleting their account does to it. */
export type ClubHandover = Pick<
  AccountRead,
  "candidates" | "suggested" | "outcome" | "refundCents"
> & { clubId: string; name: string };

export interface Me {
  user: { id: string; email: string };
  /** Null until onboarding has created the profile. */
  profile: MyProfile | null;
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string | null;
  data: NotificationTarget;
  isRead: boolean;
  createdAt: number;
}

export interface NotificationsPage {
  notifications: NotificationItem[];
  unread: number;
  nextCursor: NextCursor;
}
