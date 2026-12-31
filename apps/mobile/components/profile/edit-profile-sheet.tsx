import {
  normalizeUsername,
  useChangeUsername,
  useUpdateMe,
  useUsernameStatus,
  USERNAME_HINT,
} from "@foxing/client";
import { GENRES, type MyProfile } from "@foxing/types";
import { useState } from "react";
import { View } from "react-native";
import { FieldLabel, Line, TextField } from "@/components/ui/form-parts";
import { FormSheet } from "@/components/ui/form-sheet";
import { Pill } from "@/components/ui/pill";

/** The server's limit. */
const BIO_MAX = 500;

/** What this form once saved, as the genre it meant. One with no genre of its own is let go. */
const RENAMED: Record<string, string> = {
  fiction: "literary-fiction",
  classics: "literary-fiction",
  historical: "historical-fiction",
};
const knownGenres = (saved: string[]) => {
  const slugs = new Set(saved.map((g) => RENAMED[g] ?? g));
  return GENRES.flatMap((g) => (slugs.has(g.slug) ? [g.slug as string] : []));
};

const STATUS_WORDS = {
  same: null,
  invalid: USERNAME_HINT,
  checking: "Checking…",
  available: "Available",
  taken: "Already taken",
  unchecked: "This name could not be checked. Save to find out.",
};

export function EditProfileSheet({
  profile,
  onClose,
}: {
  profile: MyProfile;
  onClose: () => void;
}) {
  const updateMe = useUpdateMe();
  const changeUsername = useChangeUsername();
  const [displayName, setDisplayName] = useState(profile.displayName ?? "");
  const [username, setUsername] = useState(profile.username);
  const [bio, setBio] = useState(profile.bio ?? "");
  const [genresWere] = useState(() => knownGenres(profile.favoriteGenres));
  const [genres, setGenres] = useState(genresWere);
  const status = useUsernameStatus(username, profile.username);
  const refused = status === "invalid" || status === "taken";

  async function save() {
    if (
      status !== "same" &&
      (await changeUsername.run({ username: normalizeUsername(username) })) === undefined
    )
      return;
    const saved = await updateMe.run({
      displayName: displayName.trim() || null,
      bio: bio.trim() || null,
      // Sent only when changed: this list is narrowed to the genres the form knows.
      ...([...genres].sort().join() === [...genresWere].sort().join()
        ? {}
        : { favoriteGenres: genres }),
    });
    if (saved !== undefined) onClose();
  }

  return (
    <FormSheet
      title="Edit profile"
      action="Save"
      busy={updateMe.pending || changeUsername.pending}
      disabled={refused || status === "checking"}
      error={updateMe.error ?? changeUsername.error}
      onClose={onClose}
      onSave={() => void save()}
    >
      <TextField
        label="Display name"
        value={displayName}
        onChangeText={setDisplayName}
        placeholder="Your name"
        maxLength={80}
      />
      <View style={{ gap: 6 }}>
        <TextField
          label="Username"
          value={username}
          onChangeText={(v) => setUsername(v.toLowerCase().replace(/[^a-z0-9_]/g, ""))}
          autoCapitalize="none"
          maxLength={30}
        />
        {STATUS_WORDS[status] ? (
          <Line tone={refused ? "crit" : "dim"} accessibilityLiveRegion="polite">
            {STATUS_WORDS[status]}
          </Line>
        ) : null}
      </View>
      <View style={{ gap: 6 }}>
        <TextField
          label="Bio"
          tall={88}
          value={bio}
          onChangeText={setBio}
          placeholder="A few words about your reading life"
          maxLength={BIO_MAX}
        />
        <Line tone="dim" size={12}>
          {bio.length} of {BIO_MAX}
        </Line>
      </View>
      <View>
        <FieldLabel marginTop={0}>Favorite genres</FieldLabel>
        <View className="flex-row flex-wrap" style={{ gap: 8 }}>
          {GENRES.map(({ slug, label }) => {
            const on = genres.includes(slug);
            return (
              <Pill
                key={slug}
                label={label}
                active={on}
                onPress={() => setGenres(on ? genres.filter((g) => g !== slug) : [...genres, slug])}
              />
            );
          })}
        </View>
      </View>
    </FormSheet>
  );
}
