import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Sentry from "@sentry/react-native";

import { readerKey } from "@/lib/api";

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

async function save(name: string, value: unknown): Promise<void> {
  await AsyncStorage.setItem(readerKey(name), JSON.stringify(value)).catch(Sentry.captureException);
}

export async function loadPrefs(): Promise<ReaderPrefs> {
  try {
    const raw = await AsyncStorage.getItem(readerKey("prefs"));
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as Partial<ReaderPrefs>;
    // Merge so newly added prefs default rather than undefined for existing users.
    return { ...DEFAULT_PREFS, ...parsed };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export const savePrefs = (prefs: ReaderPrefs) => save("prefs", prefs);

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

export async function loadSavedThemes(): Promise<SavedTheme[]> {
  try {
    const raw = await AsyncStorage.getItem(readerKey("themes"));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedTheme[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export const saveThemes = (themes: SavedTheme[]): Promise<void> => save("themes", themes);
