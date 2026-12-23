import { isRoomOver, mayReturn, ROOM_OVER } from "@foxing/client/video-call";
import { mayEnter, roomLine } from "@foxing/client/video-rooms";
import type { RoomStatus } from "@foxing/types";
import { expect, it } from "vitest";

const status = (over: Partial<RoomStatus> = {}): RoomStatus => ({
  meetingId: "m1",
  readId: "r1",
  title: "Emma, chapters 1 to 5",
  kind: "meeting",
  state: "waiting_for_host",
  opensAt: 0,
  endsAt: 0,
  isHost: false,
  refusal: null,
  ...over,
});

it("offers the way in to the host once it is time, and to anyone else once the host has opened it", () => {
  expect(mayEnter(status())).toBe(false);
  expect(mayEnter(status({ isHost: true }))).toBe(true);
  expect(mayEnter(status({ state: "open" }))).toBe(true);
  expect(mayEnter(status({ state: "early", isHost: true }))).toBe(false);
  expect(mayEnter(status({ state: "ended", isHost: true }))).toBe(false);
});

it("never offers the way in to a person the server refuses, and says why", () => {
  const refusal = { code: "adult_required" as const, message: "Confirm you are 18 or over." };
  expect(mayEnter(status({ state: "open", refusal }))).toBe(false);
  expect(roomLine(status({ state: "open", refusal }))).toBe(refusal.message);
});

it("says where the room is", () => {
  expect(roomLine(status())).toBe("The host has not opened the room yet.");
  expect(roomLine(status({ isHost: true }))).toBe("The room is ready for you to open.");
  expect(roomLine(status({ state: "open" }))).toBe("The room is open.");
  expect(roomLine(status({ state: "ended" }))).toBe(ROOM_OVER.ended);
  const today = new Date().setHours(23, 59);
  expect(roomLine(status({ state: "early", opensAt: today }))).toBe("The room opens at 11:59 PM.");
  // Another day is named, so next week's meeting never reads as tonight's.
  const later = new Date(2031, 0, 7, 17, 45).getTime();
  expect(roomLine(status({ state: "early", opensAt: later }))).toBe(
    "The room opens on Tuesday, January 7 at 5:45 PM.",
  );
});

it("ends the call only on the video service's words for over", () => {
  expect(["kicked", "rejected", "ended", "left", "failed"].every(isRoomOver)).toBe(true);
  expect(["init", "joined", "waitlisted", "disconnected"].some(isRoomOver)).toBe(false);
  expect((["left", "failed"] as const).every(mayReturn)).toBe(true);
  expect((["kicked", "rejected", "ended"] as const).some(mayReturn)).toBe(false);
});
