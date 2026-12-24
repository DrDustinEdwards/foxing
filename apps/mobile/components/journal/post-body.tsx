import { useRouter } from "expo-router";
import { Image, Linking, Platform, Text, type TextStyle, View } from "react-native";
import { Line } from "@/components/ui/form-parts";
import { Title } from "@/components/ui/title";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { Radius } from "@/constants/shape";
import { type Block, pictureUrl, postLink, type Span } from "@/lib/journal-body";
import { webPage } from "@/lib/web-url";

const MONO = Platform.select({ ios: "Menlo", default: "monospace" });
const TEXT = { fontFamily: Fonts.ui, fontSize: 17, lineHeight: 27 } as const;

export function PostImage({
  src,
  alt,
  width,
  height,
}: {
  src: string;
  alt: string;
  width: number | null;
  height: number | null;
}) {
  const colors = useColors();
  return (
    <Image
      source={{ uri: pictureUrl(src) }}
      resizeMode="contain"
      accessible={alt !== ""}
      accessibilityRole="image"
      accessibilityLabel={alt || undefined}
      style={{
        width: "100%",
        aspectRatio: width && height ? width / height : 3 / 2,
        borderRadius: Radius,
        backgroundColor: colors.bgSunken,
      }}
    />
  );
}

/** Words with their bold, italics and links. A quotation is in the book face, which has no bold. */
function Spans({ spans, quote, style }: { spans: Span[]; quote?: boolean; style?: TextStyle }) {
  const colors = useColors();
  const router = useRouter();
  const face = (span: Span) => {
    if (span.code) return MONO;
    if (quote) return span.italic ? Fonts.book : Fonts.bookItalic;
    if (span.bold) return Fonts.strong;
    return span.italic ? Fonts.uiItalic : undefined;
  };
  return (
    <Text
      selectable
      style={[
        TEXT,
        { color: colors.textPrimary },
        quote ? { fontFamily: Fonts.bookItalic } : null,
        style,
      ]}
    >
      {spans.map((span, i) => {
        const to = span.href ? postLink(span.href) : null;
        const family = face(span);
        return (
          <Text
            key={i}
            accessibilityRole={to ? "link" : undefined}
            onPress={
              to
                ? () => ("screen" in to ? router.push(to.screen) : void Linking.openURL(to.url))
                : undefined
            }
            style={[
              family ? { fontFamily: family } : null,
              span.small ? { fontSize: 12 } : null,
              span.strike ? { textDecorationLine: "line-through" } : null,
              to ? { color: colors.brandText, textDecorationLine: "underline" } : null,
            ]}
          >
            {span.text}
          </Text>
        );
      })}
    </Text>
  );
}

function Drawn({ block, slug }: { block: Block; slug: string }) {
  const colors = useColors();
  switch (block.kind) {
    case "heading":
      return block.level <= 2 ? (
        <Title size={28} style={{ marginTop: 20 }}>
          {block.text}
        </Title>
      ) : (
        <Text
          accessibilityRole="header"
          style={{
            fontFamily: Fonts.heavy,
            fontSize: 18,
            lineHeight: 24,
            color: colors.textPrimary,
            marginTop: 12,
          }}
        >
          {block.text}
        </Text>
      );
    case "text":
      return (
        <View
          className="flex-row"
          style={{
            gap: 8,
            paddingLeft: (block.quote ? 20 : 0) + Math.max(0, block.indent - 1) * 20,
          }}
        >
          {block.indent > 0 ? (
            <Text style={[TEXT, { minWidth: 18, color: colors.textSecondary }]}>{block.mark}</Text>
          ) : null}
          <Spans spans={block.spans} quote={block.quote} style={{ flex: 1 }} />
        </View>
      );
    case "image":
      return <PostImage {...block} />;
    case "code":
      return (
        <Text
          selectable
          style={{
            fontFamily: MONO,
            fontSize: 13,
            lineHeight: 20,
            color: colors.textPrimary,
            backgroundColor: colors.bgSurface,
            borderRadius: Radius,
            padding: 12,
          }}
        >
          {block.text}
        </Text>
      );
    case "table":
      return (
        <View style={{ gap: 8 }}>
          {block.rows.map((row, r) => (
            <View key={r} className="flex-row" style={{ gap: 12 }}>
              {row.cells.map((spans, c) => (
                <Spans
                  key={c}
                  spans={spans}
                  style={{
                    flex: 1,
                    fontSize: 14,
                    lineHeight: 20,
                    ...(row.head ? { fontFamily: Fonts.strong } : {}),
                  }}
                />
              ))}
            </View>
          ))}
        </View>
      );
    case "break":
      return <View style={{ height: 12 }} />;
    case "web":
      return (
        <Line
          tone="link"
          size={15}
          onPress={() => void Linking.openURL(webPage(`journal/${slug}`))}
        >
          See this part on foxing.app
        </Line>
      );
  }
}

/** A Journal post's body. */
export function PostBody({ blocks, slug }: { blocks: Block[]; slug: string }) {
  return (
    <View style={{ gap: 16, marginTop: 8 }}>
      {blocks.map((block, i) => (
        <Drawn key={i} block={block} slug={slug} />
      ))}
    </View>
  );
}
