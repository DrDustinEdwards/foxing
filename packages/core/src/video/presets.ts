// The two RealtimeKit presets every Foxing room uses. A preset is RealtimeKit's set of permissions for a participant; the rules a
// person agreed to (rebuild-plan.md section 5, video rooms) that RealtimeKit itself enforces are written here and nowhere else:
// no recording, no livestream, no screen sharing, no chat or files, and a waiting room the host lets people out of. The fields are
// the ones Cloudflare's API lists as required for POST .../presets (api.cloudflare.com, read 2026-12-22).
//
// A changed rule gets a new name (v2), so a preset already made in the app is never read as the new one.

export const HOST_PRESET = "foxing_host_v1";
export const MEMBER_PRESET = "foxing_member_v1";

/** The most video tiles a screen shows at once; the people cap (domain/video-rooms.ts) is the same number. */
export const ROOM_MAX_PEOPLE = 25;

const OFF = "NOT_ALLOWED";
const ON = "ALLOWED";

const config = {
  view_type: "GROUP_CALL",
  // No screen can be shared: nobody's preset may produce one either.
  max_screenshare_count: 0,
  max_video_streams: { desktop: ROOM_MAX_PEOPLE, mobile: 6 },
  media: {
    video: { quality: "vga", frame_rate: 24 },
    screenshare: { quality: "hd", frame_rate: 5 },
  },
};

// Foxing draws its own room (apps/web/app/components/video), so these colors are never seen; the API requires them.
const ui = {
  design_tokens: {
    border_radius: "rounded",
    border_width: "thin",
    spacing_base: 4,
    theme: "dark",
    colors: {
      brand: { 300: "#844d1c", 400: "#9d5b22", 500: "#b26a2b", 600: "#c98144", 700: "#d99b66" },
      background: {
        600: "#3a3531",
        700: "#2e2a27",
        800: "#24211e",
        900: "#1c1a18",
        1000: "#141312",
      },
      danger: "#c0392b",
      success: "#3c8d5a",
      text: "#f4efe9",
      text_on_brand: "#ffffff",
      video_bg: "#1c1a18",
      warning: "#c98a1c",
    },
  },
};

function permissions(host: boolean) {
  return {
    // A member waits until a host accepts them; the host skips the waiting room and is the one who accepts. The API names the
    // three values and does not describe them: steps/06-video-rooms-setup.md has Dustin check this one with a second account.
    waiting_room_type: host ? "SKIP" : "SKIP_ON_ACCEPT",
    accept_waiting_requests: host,
    // The host mutes a person or turns a camera off. Removing goes through Foxing's server so it is kept (video-rooms.ts).
    disable_participant_audio: host,
    disable_participant_video: host,
    disable_participant_screensharing: host,
    kick_participant: false,
    pin_participant: host,
    can_record: false,
    can_livestream: false,
    recorder_type: "NONE",
    is_recorder: false,
    transcription_enabled: false,
    can_spotlight: false,
    can_accept_production_requests: false,
    can_change_participant_permissions: false,
    can_edit_display_name: false,
    hidden_participant: false,
    show_participant_list: true,
    media: {
      audio: { can_produce: ON },
      video: { can_produce: ON },
      screenshare: { can_produce: OFF },
    },
    // Talk in writing stays in the club's threads, where the word filter and reports already work.
    chat: {
      public: { can_send: false, text: false, files: false },
      private: { can_send: false, can_receive: false, text: false, files: false },
    },
    polls: { can_create: false, can_vote: false, can_view: false },
    plugins: { can_start: false, can_close: false, can_edit_config: false, config: {} },
    connected_meetings: {
      can_alter_connected_meetings: false,
      can_switch_connected_meetings: false,
      can_switch_to_parent_meeting: false,
    },
  };
}

/** The body of POST .../presets for each of the two: the host's, then a member's. */
export const roomPresets = () =>
  [
    { name: HOST_PRESET, config, ui, permissions: permissions(true) },
    { name: MEMBER_PRESET, config, ui, permissions: permissions(false) },
  ] as const;
