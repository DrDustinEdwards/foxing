import { GENRES } from "@foxing/types";
import { useState } from "react";
import { ScrollView, TextInput, View } from "react-native";
import { inputStyle } from "@/components/ui/form-parts";
import { Pill } from "@/components/ui/pill";
import { useColors } from "@/constants/colors";

export interface Found {
  q?: string;
  genre?: string;
}

/** A search box and a row of genres over a list of clubs or reads. The search runs when it is sent, not at each letter. */
export function Finder({
  label,
  found,
  onFind,
}: {
  label: string;
  found: Found;
  onFind: (found: Found) => void;
}) {
  const colors = useColors();
  const [typed, setTyped] = useState(found.q ?? "");
  const q = typed.trim() || undefined;
  return (
    <View style={{ gap: 10 }}>
      <TextInput
        value={typed}
        onChangeText={(text) => {
          setTyped(text);
          // An emptied box is the whole list again.
          if (!text.trim() && found.q) onFind({ genre: found.genre });
        }}
        onSubmitEditing={() => onFind({ q, genre: found.genre })}
        placeholder={label}
        placeholderTextColor={colors.textSecondary}
        accessibilityLabel={label}
        maxLength={120}
        autoCorrect={false}
        returnKeyType="search"
        style={inputStyle(colors)}
      />
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ gap: 6 }}
      >
        <Pill label="All" active={!found.genre} onPress={() => onFind({ q })} />
        {GENRES.map((g) => (
          <Pill
            key={g.slug}
            label={g.label}
            active={found.genre === g.slug}
            onPress={() => onFind({ q, genre: g.slug })}
          />
        ))}
      </ScrollView>
    </View>
  );
}
