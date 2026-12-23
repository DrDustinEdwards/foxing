import { useEffect, useState } from "react";
import { UnderlineTabs } from "@/components/ui/underline-tabs";
import { SheetCloseBar } from "@/components/ui/sheet-close-bar";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";
import {
  type ReaderPrefs,
  type SavedTheme,
  loadSavedThemes,
  saveThemes,
} from "@/lib/reader-settings";
import { LanguageTab } from "./typography-language-tab";
import { CanvasTab, FontTab, ThemesTab } from "./typography-tabs";

const TABS = [
  { key: "font", label: "Font" },
  { key: "canvas", label: "Page" },
  { key: "themes", label: "Themes" },
  { key: "language", label: "Language" },
] as const;

/** Half the screen, so the page behind it shows each change. Mount it only while it is open. */
export function TypographySheet({
  prefs,
  userId,
  bookId,
  onChangePrefs,
  onClose,
}: {
  prefs: ReaderPrefs;
  userId: string | null;
  bookId: string;
  onChangePrefs: (next: ReaderPrefs) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<(typeof TABS)[number]["key"]>("font");
  const [themes, setThemes] = useState<SavedTheme[]>([]);
  useEffect(() => {
    void loadSavedThemes(userId).then(setThemes);
  }, [userId]);

  const change = (some: Partial<ReaderPrefs>) => onChangePrefs({ ...prefs, ...some });
  function keepThemes(next: SavedTheme[]) {
    setThemes(next);
    void saveThemes(userId, next);
  }

  return (
    <SheetScaffold
      visible
      onClose={onClose}
      variant="bottom"
      maxHeight="60%"
      contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 12 }}
      header={
        <>
          <SheetCloseBar onClose={onClose}>Reading</SheetCloseBar>
          <UnderlineTabs tabs={TABS} active={tab} onChange={setTab} />
        </>
      }
    >
      {tab === "font" ? <FontTab prefs={prefs} onChange={change} /> : null}
      {tab === "canvas" ? <CanvasTab prefs={prefs} onChange={change} /> : null}
      {tab === "themes" ? (
        <ThemesTab
          themes={themes}
          onKeep={keepThemes}
          prefs={prefs}
          // Only the look changes: a preset sets the text size; a saved theme also its page. The reader's translation language and
          // popular-highlights choice are not part of a theme.
          onApply={(theme) =>
            change({
              fontSize: theme.prefs.fontSize,
              ...(theme.isPreset ? {} : { canvasTheme: theme.prefs.canvasTheme }),
            })
          }
        />
      ) : null}
      {tab === "language" ? <LanguageTab prefs={prefs} onChange={change} bookId={bookId} /> : null}
    </SheetScaffold>
  );
}
