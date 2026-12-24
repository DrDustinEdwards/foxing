import { count } from "@foxing/client/read-words";
import {
  keys,
  useAddListBook,
  useDeleteList,
  useListPage,
  useRemoveListBook,
  useUpdateList,
} from "@foxing/client";
import type { ListPage } from "@foxing/types";
import { useLocalSearchParams, useRouter } from "expo-router";
import { PencilSimple, Trash } from "phosphor-react-native";
import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, View } from "react-native";
import { CoverBox } from "@/components/book/cover-box";
import { ListLikeButton } from "@/components/lists/list-like-button";
import { ListSheet } from "@/components/lists/list-sheet";
import { BookSearch } from "@/components/reads/book-search";
import { ReportButton } from "@/components/safety/report-button";
import { BackHeader } from "@/components/ui/back-header";
import { Button } from "@/components/ui/button";
import { CARD } from "@/components/ui/card";
import { ErrorScreen } from "@/components/ui/error-state";
import { confirmAct, confirmRemove, Line, Problem } from "@/components/ui/form-parts";
import { usePull } from "@/components/ui/pull-scroll";
import { Screen } from "@/components/ui/screen";
import { SheetCloseBar } from "@/components/ui/sheet-close-bar";
import { SheetScaffold } from "@/components/ui/sheet-scaffold";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

type ListBook = ListPage["books"][number];

export default function ListDetailScreen() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const query = useListPage(id);
  if (query.isPending)
    return (
      <Screen className="items-center justify-center">
        <ActivityIndicator color={colors.brandUi} />
      </Screen>
    );
  if (!query.data) return <ErrorScreen query={query} notFound="List not found." />;
  return <List page={query.data} />;
}

function Row({ b, onRemove }: { b: ListBook; onRemove?: () => void }) {
  const colors = useColors();
  const router = useRouter();
  const { book } = b;
  const title = book?.title ?? "Unknown";
  return (
    <View className={`${CARD} flex-row p-3`} style={{ gap: 12 }}>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={[title, book?.author, b.note].filter(Boolean).join(", ")}
        disabled={!book}
        onPress={() => router.push(`/book/${book!.slug}`)}
        className="flex-1 flex-row"
        style={{ gap: 12 }}
      >
        <CoverBox uri={book?.coverUrl} width={48} radius={4} />
        <View style={{ flex: 1, gap: 2 }}>
          <Line tone="strong" size={14} style={{ fontFamily: Fonts.uiMedium }} numberOfLines={2}>
            {title}
          </Line>
          <Line tone="dim" size={12} numberOfLines={1}>
            {book?.author}
          </Line>
          {b.note ? (
            <Line size={12} numberOfLines={3}>
              {b.note}
            </Line>
          ) : null}
        </View>
      </Pressable>
      {onRemove ? (
        <Pressable
          onPress={onRemove}
          hitSlop={12}
          style={{ padding: 4 }}
          accessibilityRole="button"
          accessibilityLabel={`Take ${title} off the list`}
        >
          <Trash color={colors.textSecondary} size={16} />
        </Pressable>
      ) : null}
    </View>
  );
}

function List({ page }: { page: ListPage }) {
  const colors = useColors();
  const router = useRouter();
  const { list, books, isOwner, likeCount } = page;
  const update = useUpdateList();
  const del = useDeleteList();
  const add = useAddListBook();
  const remove = useRemoveListBook();
  const pull = usePull([keys.list(list.id)]);
  const [sheet, setSheet] = useState<"edit" | "add" | null>(null);
  const close = () => setSheet(null);

  return (
    <Screen>
      <BackHeader title={list.title}>
        {isOwner ? (
          <Pressable
            onPress={() => setSheet("edit")}
            accessibilityRole="button"
            accessibilityLabel="Edit list"
            hitSlop={10}
            className="p-2"
          >
            <PencilSimple color={colors.textSecondary} size={20} />
          </Pressable>
        ) : (
          <>
            <ReportButton
              person={page.owner}
              targetType="reader_list"
              targetId={list.id}
              onBlocked={() => router.back()}
            />
            <ListLikeButton listId={list.id} liked={page.liked} count={likeCount} />
          </>
        )}
      </BackHeader>

      <FlatList
        data={books}
        keyExtractor={(b) => b.bookId}
        contentContainerStyle={{ padding: 16, paddingBottom: 48, gap: 8 }}
        refreshControl={pull}
        ListHeaderComponent={
          <View style={{ gap: 8, marginBottom: 8 }}>
            {list.description ? <Line size={14}>{list.description}</Line> : null}
            <Line tone="dim" size={12}>
              {[
                list.isPublic ? "Public" : "Private",
                count(books.length, "book"),
                list.isPublic && likeCount > 0 && count(likeCount, "like"),
              ]
                .filter(Boolean)
                .join(" · ")}
            </Line>
            {isOwner ? <Button label="Add a book" onPress={() => setSheet("add")} /> : null}
            <Problem error={remove.error ?? del.error} />
          </View>
        }
        renderItem={({ item: b }) => (
          <Row
            b={b}
            onRemove={
              isOwner
                ? () =>
                    confirmAct({
                      title: "Take this book off the list?",
                      body: [
                        "This changes the list and nothing else: your shelves stay as they are.",
                      ],
                      action: "Take off",
                      cancelLabel: "Keep it",
                      destructive: true,
                      perform: () => remove.fire({ listId: list.id, bookId: b.bookId }),
                    })
                : undefined
            }
          />
        )}
        ListFooterComponent={
          isOwner ? (
            <View style={{ marginTop: 24 }}>
              <Button
                label="Delete list"
                destructive
                disabled={del.pending}
                onPress={() =>
                  confirmRemove(
                    "list",
                    true,
                    () => void del.run({ id: list.id }).then((gone) => gone && router.back()),
                  )
                }
              />
            </View>
          ) : undefined
        }
      />

      {sheet === "edit" ? (
        <ListSheet
          list={list}
          write={update}
          onClose={close}
          onSave={(input) =>
            void update.run({ id: list.id, ...input }).then((saved) => saved && close())
          }
        />
      ) : null}
      <SheetScaffold
        visible={sheet === "add"}
        onClose={close}
        contentContainerStyle={{ padding: 16, paddingBottom: 32, gap: 12 }}
        header={<SheetCloseBar onClose={close}>Add a book</SheetCloseBar>}
      >
        <Problem error={add.error} />
        {add.pending ? (
          <ActivityIndicator color={colors.brandUi} />
        ) : (
          <BookSearch
            label="Book"
            help="Any book in the catalog can go on a list."
            onPick={(book) =>
              void add.run({ listId: list.id, bookId: book.id }).then((added) => added && close())
            }
          />
        )}
      </SheetScaffold>
    </Screen>
  );
}
