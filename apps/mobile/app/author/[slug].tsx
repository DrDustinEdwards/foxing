import { count } from "@foxing/client/read-words";
import { useAuthor, useLibrary } from "@foxing/client";
import type * as W from "@foxing/types";
import { ActivityIndicator, ScrollView, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Bookmark, CheckCircle, Clock, Pause, XCircle } from "phosphor-react-native";
import { BookTile } from "@/components/book/book-tile";
import { shelfLabel } from "@/components/library/library-types";
import { BackHeader } from "@/components/ui/back-header";
import { ErrorScreen } from "@/components/ui/error-state";
import { Heading, Line } from "@/components/ui/form-parts";
import { Screen } from "@/components/ui/screen";
import { SectionBlock } from "@/components/ui/section-label";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

const STATUS_ICONS: Record<W.ShelfStatus, typeof Clock> = {
  want: Bookmark,
  reading: Clock,
  paused: Pause,
  finished: CheckCircle,
  abandoned: XCircle,
};

export default function AuthorScreen() {
  const colors = useColors();
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const author = useAuthor(slug);
  const statuses = new Map(useLibrary().data?.map((e) => [e.bookId, e.status]));
  const page = author.data;

  if (author.isPending) {
    return (
      <Screen className="items-center justify-center">
        <ActivityIndicator color={colors.brandUi} />
      </Screen>
    );
  }
  if (!page) return <ErrorScreen query={author} notFound="We couldn't find that author." />;

  return (
    <Screen>
      <BackHeader />
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 48 }}>
        <Heading size={28}>{page.name}</Heading>
        <Line size={12} tone="dim">
          {count(page.bookCount, "work")} in Foxing
          {page.yearRange ? `, ${page.yearRange.first} to ${page.yearRange.last}` : ""}
        </Line>

        {page.bio ? (
          <SectionBlock inset={0} title="About">
            <Text
              style={{
                fontFamily: Fonts.body,
                fontSize: 15,
                color: colors.textPrimary,
                lineHeight: 23,
              }}
            >
              {page.bio}
            </Text>
          </SectionBlock>
        ) : null}

        <SectionBlock inset={0} title="Works in Foxing">
          <View className="flex-row flex-wrap justify-between" style={{ rowGap: 14 }}>
            {page.books.map((b) => {
              const status = statuses.get(b.id);
              return (
                <BookTile
                  key={b.id}
                  book={{ ...b, author: page.name }}
                  state={status && `on ${shelfLabel(status)}`}
                  badge={status ? <StatusBadge status={status} /> : null}
                  onPress={() => router.push(`/book/${b.slug}`)}
                />
              );
            })}
          </View>
        </SectionBlock>
      </ScrollView>
    </Screen>
  );
}

function StatusBadge({ status }: { status: W.ShelfStatus }) {
  const colors = useColors();
  const Icon = STATUS_ICONS[status];
  return (
    <View
      className="absolute items-center justify-center rounded-full"
      style={{ top: 6, right: 6, width: 22, height: 22, backgroundColor: colors.brandUi }}
    >
      <Icon
        color={colors.textOnBrand}
        size={12}
        weight={status === "finished" ? "fill" : "regular"}
      />
    </View>
  );
}
