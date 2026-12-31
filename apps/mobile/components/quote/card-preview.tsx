import { View, Text, Image } from "react-native";
import { Highlighter, BookOpen } from "phosphor-react-native";
import { Fonts } from "@/constants/fonts";
import type { CardType, TemplateDef } from "./types";
import { RatingStars } from "@/components/book/rating-stars";

interface CardPreviewProps {
  cardType: CardType;
  template: TemplateDef;
  passage: string;
  bookTitle: string;
  author: string;
  coverUrl: string | null;
  ratingHalf: number;
  daysToRead: number | null;
  highlightCount: number | null;
  progress: number | null;
  deepLink: string;
  /** The cover is on the card, or will not come: the card can be pictured. */
  onCoverLoaded: () => void;
}

/** A long passage is set smaller, so all of it is on the picture. */
function passageType(passage: string) {
  if (passage.length > 320) return { fontSize: 13, lineHeight: 19, numberOfLines: 16 };
  if (passage.length > 200) return { fontSize: 15, lineHeight: 22, numberOfLines: 13 };
  return { fontSize: 18, lineHeight: 26, numberOfLines: 10 };
}

/** The writing's own color, thin: seen on a light card and on a dark one. */
const faint = (template: TemplateDef) => `${template.bodyColor}26`;

export function CardPreview(props: CardPreviewProps) {
  const { cardType, template, bookTitle, author, deepLink } = props;
  const baseStyle = {
    aspectRatio: 4 / 5,
    borderRadius: 14,
    overflow: "hidden" as const,
    backgroundColor: template.background,
    padding: 24,
    borderWidth: template.borderColor ? 1 : 0,
    borderColor: template.borderColor ?? "transparent",
  };

  if (cardType === "finished") return <FinishedCard {...props} baseStyle={baseStyle} />;
  if (cardType === "reading") return <ReadingCard {...props} baseStyle={baseStyle} />;

  const { numberOfLines, ...type } = passageType(props.passage);
  return (
    <View style={baseStyle}>
      <View style={{ flex: 1, justifyContent: "center" }}>
        <Text
          style={{
            fontFamily: Fonts.bookItalic,
            ...type,
            color: template.bodyColor,
          }}
          numberOfLines={numberOfLines}
        >
          {props.passage ? `“${props.passage}”` : "Your passage will appear here."}
        </Text>
      </View>
      <CardFooter template={template} bookTitle={bookTitle} author={author} deepLink={deepLink} />
    </View>
  );
}

function FinishedCard({
  template,
  bookTitle,
  author,
  coverUrl,
  ratingHalf,
  daysToRead,
  highlightCount,
  deepLink,
  onCoverLoaded,
  baseStyle,
}: CardPreviewProps & { baseStyle: object }) {
  return (
    <View style={baseStyle}>
      <View style={{ flex: 1, alignItems: "center" }}>
        <Text
          style={{
            fontFamily: Fonts.bookItalic,
            fontSize: 16,
            color: template.metaColor,
            marginBottom: 18,
          }}
        >
          I just finished
        </Text>
        <CardCover
          template={template}
          coverUrl={coverUrl}
          width={140}
          height={210}
          onLoaded={onCoverLoaded}
        />
        <CardBookTitle template={template} bookTitle={bookTitle} author={author} />
        {ratingHalf > 0 ? (
          <View style={{ marginTop: 10 }}>
            <RatingStars ratingHalf={ratingHalf} size={14} color={template.bodyColor} />
          </View>
        ) : null}
        {daysToRead != null || highlightCount != null ? (
          <View className="flex-row items-center" style={{ marginTop: 10, gap: 12 }}>
            {daysToRead != null ? (
              <Text style={{ fontFamily: Fonts.ui, fontSize: 11, color: template.metaColor }}>
                {daysToRead} day{daysToRead === 1 ? "" : "s"}
              </Text>
            ) : null}
            {highlightCount != null ? (
              <View className="flex-row items-center" style={{ gap: 4 }}>
                <Highlighter color={template.metaColor} size={11} />
                <Text style={{ fontFamily: Fonts.ui, fontSize: 11, color: template.metaColor }}>
                  {highlightCount}
                </Text>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
      <CardFooter template={template} bookTitle="" author="" deepLink={deepLink} />
    </View>
  );
}

function ReadingCard({
  template,
  bookTitle,
  author,
  coverUrl,
  progress,
  deepLink,
  onCoverLoaded,
  baseStyle,
}: CardPreviewProps & { baseStyle: object }) {
  const pct = typeof progress === "number" ? Math.round(progress * 100) : null;
  return (
    <View style={baseStyle}>
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <Text
          style={{
            fontFamily: Fonts.bookItalic,
            fontSize: 16,
            color: template.metaColor,
            marginBottom: 16,
          }}
        >
          I'm reading
        </Text>
        <CardCover
          template={template}
          coverUrl={coverUrl}
          width={130}
          height={195}
          onLoaded={onCoverLoaded}
        />
        <CardBookTitle template={template} bookTitle={bookTitle} author={author} />
        {pct !== null ? (
          <View style={{ marginTop: 18, width: "70%" }}>
            <View
              style={{
                height: 4,
                borderRadius: 2,
                backgroundColor: faint(template),
                overflow: "hidden",
              }}
            >
              <View
                style={{
                  width: `${pct}%`,
                  height: 4,
                  backgroundColor: template.wordmarkColor,
                }}
              />
            </View>
            <Text
              style={{
                fontFamily: Fonts.ui,
                fontSize: 11,
                color: template.metaColor,
                textAlign: "center",
                marginTop: 6,
              }}
            >
              {pct}% complete
            </Text>
          </View>
        ) : null}
        <Text
          style={{
            fontFamily: Fonts.uiMedium,
            fontSize: 12,
            color: template.metaColor,
            marginTop: 16,
          }}
        >
          Join me on Foxing
        </Text>
      </View>
      <CardFooter template={template} bookTitle="" author="" deepLink={deepLink} />
    </View>
  );
}

function CardFooter({
  template,
  bookTitle,
  author,
  deepLink,
}: {
  template: TemplateDef;
  bookTitle: string;
  author: string;
  deepLink: string;
}) {
  return (
    <View>
      {bookTitle ? (
        <Text
          style={{ fontFamily: Fonts.uiMedium, fontSize: 12, color: template.metaColor }}
          numberOfLines={1}
        >
          {bookTitle}
        </Text>
      ) : null}
      {author ? (
        <Text
          style={{ fontFamily: Fonts.ui, fontSize: 11, color: template.metaColor, marginTop: 2 }}
          numberOfLines={1}
        >
          {author}
        </Text>
      ) : null}
      <Text
        style={{
          fontFamily: Fonts.ui,
          fontSize: 10,
          color: template.metaColor,
          marginTop: 6,
        }}
        numberOfLines={1}
      >
        {deepLink}
      </Text>
      <Text
        style={{
          fontFamily: Fonts.strong,
          fontSize: 11,
          color: template.wordmarkColor,
          position: "absolute",
          right: 0,
          bottom: 0,
        }}
      >
        Foxing
      </Text>
    </View>
  );
}

function CardCover({
  template,
  coverUrl,
  width,
  height,
  onLoaded,
}: {
  template: CardPreviewProps["template"];
  coverUrl?: string | null;
  width: number;
  height: number;
  onLoaded: () => void;
}) {
  if (coverUrl)
    return (
      <Image
        source={{ uri: coverUrl }}
        onLoadEnd={onLoaded}
        style={{ width, height, borderRadius: 6, marginBottom: 16 }}
      />
    );
  return (
    <View
      style={{
        width,
        height,
        borderRadius: 6,
        backgroundColor: faint(template),
        alignItems: "center",
        justifyContent: "center",
        marginBottom: 16,
      }}
    >
      <BookOpen color={template.bodyColor} size={28} />
    </View>
  );
}

function CardBookTitle({
  template,
  bookTitle,
  author,
}: {
  template: CardPreviewProps["template"];
  bookTitle: string;
  author?: string | null;
}) {
  return (
    <>
      <Text
        style={{
          fontFamily: Fonts.heavy,
          fontSize: 18,
          color: template.bodyColor,
          textAlign: "center",
        }}
        numberOfLines={2}
      >
        {bookTitle}
      </Text>
      {author ? (
        <Text
          style={{ fontFamily: Fonts.ui, fontSize: 13, color: template.metaColor, marginTop: 4 }}
        >
          {author}
        </Text>
      ) : null}
    </>
  );
}
