import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Sentry from "@sentry/react-native";
import { readerKey } from "@/lib/api";

export interface PositionEntry {
  spot: string;
  chapter: string | null;
  timestamp: number;
  progress: number;
}

const MAX_ENTRIES = 50;

const key = (bookId: string) => readerKey(`position-history.${bookId}`);

export async function loadHistory(bookId: string): Promise<PositionEntry[]> {
  try {
    const raw = await AsyncStorage.getItem(key(bookId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as PositionEntry[];
    return Array.isArray(parsed) ? parsed.slice(-MAX_ENTRIES) : [];
  } catch {
    return [];
  }
}

export async function saveHistory(bookId: string, history: PositionEntry[]): Promise<void> {
  try {
    const trimmed = history.slice(-MAX_ENTRIES);
    await AsyncStorage.setItem(key(bookId), JSON.stringify(trimmed));
  } catch (e) {
    Sentry.captureException(e);
  }
}

/** False when the phone could not clear it. */
export async function clearHistory(bookId: string): Promise<boolean> {
  try {
    await AsyncStorage.removeItem(key(bookId));
    return true;
  } catch (e) {
    Sentry.captureException(e);
    return false;
  }
}

export function appendEntry(history: PositionEntry[], entry: PositionEntry): PositionEntry[] {
  const last = history[history.length - 1];
  if (last && last.spot === entry.spot) {
    const out = history.slice(0, -1);
    out.push(entry);
    return out;
  }
  return [...history, entry].slice(-MAX_ENTRIES);
}
