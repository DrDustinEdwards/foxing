import { webPage } from "@/lib/web-url";
import * as MediaLibrary from "expo-media-library";
import { useLocalSearchParams } from "expo-router";
import * as Sharing from "expo-sharing";
import { useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Alert, Platform, Share, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-controller";
import ViewShot, { type ViewShotRef } from "react-native-view-shot";
import { BookDone } from "@/components/quote/book-done";
import { CardPreview } from "@/components/quote/card-preview";
import { TemplatePicker } from "@/components/quote/template-picker";
import { type CardType, TEMPLATES, type TemplateId } from "@/components/quote/types";
import { BackHeader } from "@/components/ui/back-header";
import { Button } from "@/components/ui/button";
import { Line, TextField } from "@/components/ui/form-parts";
import { Screen } from "@/components/ui/screen";
import { SectionLabel } from "@/components/ui/section-label";

const CARDS: Record<CardType, { title: string; template: TemplateId }> = {
  quote: { title: "Quote card", template: "minimal" },
  finished: { title: "I finished", template: "ornate" },
  reading: { title: "I'm reading", template: "dark" },
};

/** A number from the route; null when it carries none. */
const count = (param: string | undefined) => (param && Number(param) >= 0 ? Number(param) : null);

export default function QuoteCardScreen() {
  const params = useLocalSearchParams<{
    type?: string;
    passageText?: string;
    bookTitle?: string;
    author?: string;
    bookId?: string;
    /** The book's page on the website is named by its slug: an id answers only by a redirect. */
    bookSlug?: string;
    coverUrl?: string;
    ratingHalf?: string;
    daysToRead?: string;
    highlightCount?: string;
    progress?: string;
    nextSlug?: string;
    nextTitle?: string;
  }>();
  const cardType = params.type === "finished" || params.type === "reading" ? params.type : "quote";
  const [template, setTemplate] = useState(CARDS[cardType].template);
  const [passage, setPassage] = useState((params.passageText ?? "").slice(0, 500));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [sharing, setSharing] = useState(false);
  const shot = useRef<ViewShotRef | null>(null);
  const [coverLoaded, setCoverLoaded] = useState(false);
  // A picture taken before the cover is in would be shared without it.
  const waiting = busy || (cardType !== "quote" && !!params.coverUrl && !coverLoaded);

  const bookTitle = params.bookTitle || "Unknown title";
  const author = params.author ?? "";
  const link = webPage(
    params.bookSlug ? `books/${encodeURIComponent(params.bookSlug)}` : "",
  ).replace(/\/$/, "");
  const by = `“${bookTitle}”${author ? ` by ${author}` : ""}`;
  const message = {
    finished: `I just finished ${by} on Foxing. ${link}`,
    reading: `I'm reading ${by} on Foxing. Join me: ${link}`,
    quote: `“${passage.trim()}”\n\n${[bookTitle, author].filter(Boolean).join(", ")}\n\nShared from Foxing`,
  }[cardType];

  useEffect(() => {
    if (!notice) return;
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(notice);
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  /** Takes the picture and does something with it; `failed` is said when either cannot be done. */
  async function withCard(failed: string, send: (uri: string) => Promise<unknown>) {
    if (cardType === "quote" && !passage.trim()) return setNotice("Add a passage first.");
    setBusy(true);
    try {
      await send(await shot.current!.capture!());
    } catch {
      setNotice(failed);
    } finally {
      setBusy(false);
    }
  }

  // Android's share sheet takes a picture as a file or words, not both, and the card carries its book and link.
  const share = () =>
    withCard("The card could not be shared. Try again.", (uri) =>
      Platform.OS === "ios"
        ? Share.share({ url: uri, message })
        : Sharing.shareAsync(uri, { mimeType: "image/png", dialogTitle: "Share the card" }),
    );
  const save = () =>
    withCard("The card could not be saved to Photos. Try again.", async (uri) => {
      const { granted } = await MediaLibrary.requestPermissionsAsync(true, ["photo"]);
      if (!granted)
        return Alert.alert(
          "Photos is off for Foxing",
          "Allow it in your phone's settings to save the card.",
        );
      await MediaLibrary.Asset.create(uri);
      setNotice("Saved to Photos.");
    });

  if (cardType === "finished" && !sharing && params.bookId)
    return (
      <BookDone
        bookId={params.bookId}
        title={bookTitle}
        coverUrl={params.coverUrl || null}
        days={count(params.daysToRead)}
        next={params.nextSlug ? { slug: params.nextSlug, title: params.nextTitle ?? "" } : null}
        onShare={() => setSharing(true)}
      />
    );

  return (
    <Screen>
      <BackHeader title={CARDS[cardType].title} />
      <KeyboardAwareScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: 16, paddingBottom: 32 }}
        keyboardShouldPersistTaps="handled"
        bottomOffset={24}
      >
        {/* The picture is of this box alone. collapsable={false}: Android would otherwise flatten it away and miss it. */}
        <ViewShot ref={shot} options={{ format: "png" }}>
          <View collapsable={false}>
            <CardPreview
              cardType={cardType}
              template={TEMPLATES[template]}
              passage={passage}
              bookTitle={bookTitle}
              author={author}
              coverUrl={params.coverUrl || null}
              ratingHalf={count(params.ratingHalf) ?? 0}
              daysToRead={count(params.daysToRead)}
              highlightCount={count(params.highlightCount)}
              progress={count(params.progress)}
              deepLink={link.replace("https://", "")}
              onCoverLoaded={() => setCoverLoaded(true)}
            />
          </View>
        </ViewShot>

        <SectionLabel style={{ marginTop: 18, marginBottom: 8 }}>Template</SectionLabel>
        <TemplatePicker template={template} setTemplate={setTemplate} />

        {cardType === "quote" ? (
          <View style={{ marginTop: 18 }}>
            <TextField
              label="Passage"
              tall={110}
              maxLength={500}
              value={passage}
              onChangeText={setPassage}
            />
          </View>
        ) : null}
        <View accessibilityLiveRegion="polite" style={{ marginTop: 12 }}>
          {notice ? (
            <Line tone="strong" size={14}>
              {notice}
            </Line>
          ) : null}
        </View>
      </KeyboardAwareScrollView>

      <View className="flex-row items-center gap-2 px-4 py-3">
        <Button quiet grow label="Save" disabled={waiting} onPress={() => void save()} />
        <Button grow label="Share" disabled={waiting} onPress={() => void share()} />
      </View>
    </Screen>
  );
}
