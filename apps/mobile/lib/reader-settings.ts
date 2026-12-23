import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Sentry from "@sentry/react-native";

export type CanvasTheme = "default" | "sepia" | "dark" | "oled";
export type FontSizeStep = "xs" | "s" | "m" | "l" | "xl" | "2xl" | "3xl";

export interface ReaderPrefs {
  fontSize: FontSizeStep;
  canvasTheme: CanvasTheme;
  popularHighlightsEnabled: boolean;
  targetLanguage: string;
}

export const DEFAULT_PREFS: ReaderPrefs = {
  fontSize: "m",
  canvasTheme: "dark",
  popularHighlightsEnabled: false,
  targetLanguage: "Spanish",
};

export const FONT_SIZE_PX: Record<FontSizeStep, number> = {
  xs: 14,
  s: 16,
  m: 18,
  l: 20,
  xl: 22,
  "2xl": 26,
  "3xl": 30,
};

const key = (kind: "prefs" | "themes", userId: string | null) => `reader.${userId}.${kind}`;

async function save(at: string, value: unknown): Promise<void> {
  await AsyncStorage.setItem(at, JSON.stringify(value)).catch(Sentry.captureException);
}

export async function loadPrefs(userId: string | null): Promise<ReaderPrefs> {
  try {
    const raw = await AsyncStorage.getItem(key("prefs", userId));
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<ReaderPrefs>;
    // Merge so newly added prefs default rather than undefined for existing users.
    return { ...DEFAULT_PREFS, ...parsed };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export const savePrefs = (userId: string | null, prefs: ReaderPrefs) =>
  save(key("prefs", userId), prefs);

export interface SavedTheme {
  id: string;
  name: string;
  prefs: ReaderPrefs;
  isPreset?: boolean;
}

/** A reader deletes one to save another. */
export const MAX_THEMES = 5;

export const PRESET_THEMES: SavedTheme[] = [
  {
    id: "preset-compact",
    name: "Compact",
    isPreset: true,
    prefs: { ...DEFAULT_PREFS, fontSize: "s" },
  },
  {
    id: "preset-standard",
    name: "Standard",
    isPreset: true,
    prefs: { ...DEFAULT_PREFS },
  },
  {
    id: "preset-large",
    name: "Large",
    isPreset: true,
    prefs: { ...DEFAULT_PREFS, fontSize: "xl" },
  },
  {
    id: "preset-low-vision",
    name: "Low vision",
    isPreset: true,
    prefs: { ...DEFAULT_PREFS, fontSize: "3xl" },
  },
];

export async function loadSavedThemes(userId: string | null): Promise<SavedTheme[]> {
  try {
    const raw = await AsyncStorage.getItem(key("themes", userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedTheme[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const saveThemes = (userId: string | null, themes: SavedTheme[]): Promise<void> =>
  save(key("themes", userId), themes);
