import { count } from "@foxing/client/read-words";
import { Screen } from "@/components/ui/screen";
import {
  keys,
  useBookStatuses,
  useDeleteShelf,
  useLibrary,
  useSetBookStatus,
  useShelf,
  useShelves,
  useToggleShelfBook,
} from "@foxing/client";
import type * as W from "@foxing/types";
import { useCallback, useMemo, useState } from "react";
import { View, Text, Pressable, FlatList, ActivityIndicator, Alert } from "react-native";
import { useRouter } from "expo-router";
import { bookPath } from "@/lib/book-path";
import { bulkRemovable } from "@/lib/bulk-remove";
import { useDownloads } from "@/lib/use-downloads";
import {
  CaretDown,
  Check,
  DeviceMobileSlash,
  MinusCircle,
  Trash,
  ArrowsLeftRight,
} from "phosphor-react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { ErrorState } from "@/components/ui/error-state";
import { Problem, ShowMore } from "@/components/ui/form-parts";
import { usePull } from "@/components/ui/pull-scroll";
import { ShelfTabs } from "@/components/library/shelf-tabs";
import { LibraryEmptyState } from "@/components/library/library-empty-state";
import { AddBookSheet } from "@/components/library/add-book-sheet";
import { BoughtBooks } from "@/components/library/bought-books";
import { LibraryTile } from "@/components/library/library-tile";
import { TabHead } from "@/components/ui/tab-head";
import { Title } from "@/components/ui/title";
import { Button } from "@/components/ui/button";
import { BulkActionButton, BulkShelfPicker } from "@/components/library/bulk-actions";
import { CreateShelfSheet } from "@/components/library/create-shelf-sheet";
import {
  type BookRow,
  SORT_OPTIONS,
  type ShelfKey,
  type SortKey,
} from "@/components/library/library-types";

export default function Library() {
  const colors = useColors();
  const router = useRouter();
  const shelves = useShelves().data ?? [];
  const deleteShelf = useDeleteShelf();
  const setBookStatus = useSetBookStatus();
  const toggleShelfBook = useToggleShelfBook();
  const { downloaded, removeDownloads } = useDownloads();
  const pull = usePull([keys.library, keys.shelves]);
  const [activeShelf, setActiveShelf] = useState<ShelfKey>({
    kind: "status",
    status: "reading",
    label: "Reading",
  });
  const customShelf = useShelf(activeShelf.kind === "custom" ? activeShelf.shelfId : "");
  const [createShelfOpen, setCreateShelfOpen] = useState(false);
  const [sort, setSort] = useState<SortKey>("updated");
  const [sortPickerOpen, setSortPickerOpen] = useState(false);
  const library = useLibrary(activeShelf.kind === "status" ? activeShelf.status : "reading", {
    sort,
  });
  const statuses = useBookStatuses().data;
  const [addOpen, setAddOpen] = useState(false);

  const [editMode, setEditMode] = useState(false);
  const [selectedBookIds, setSelectedBookIds] = useState<Set<string>>(new Set());
  const [bulkShelfPickerOpen, setBulkShelfPickerOpen] = useState(false);

  const books = useMemo<BookRow[]>(() => {
    if (activeShelf.kind === "status")
      return library.data?.pages.flatMap((page) => page.books) ?? [];
    return (customShelf.data?.books ?? [])
      .map(({ id, ...b }) => ({
        ...b,
        bookId: id,
        status: statuses?.[id] ?? null,
      }))
      .sort((a, b) => {
        if (sort === "title") return a.title.localeCompare(b.title);
        if (sort === "author") return a.author.localeCompare(b.author);
        return b.updatedAt - a.updatedAt;
      });
  }, [activeShelf, library.data, customShelf.data, statuses, sort]);
  const active = activeShelf.kind === "status" ? library : customShelf;

  const exitBulkEdit = useCallback(() => {
    setEditMode(false);
    setSelectedBookIds(new Set());
  }, []);

  // Switching shelf leaves bulk edit, so the selection never carries over to another shelf.
  const selectShelf = useCallback(
    (shelf: ShelfKey) => {
      setActiveShelf(shelf);
      exitBulkEdit();
    },
    [exitBulkEdit],
  );

  const setStatus = useCallback(
    (row: BookRow, status: W.ShelfStatus | null) =>
      setBookStatus.fire({
        bookId: row.bookId,
        status,
        book: { ...row, id: row.bookId },
      }),
    [setBookStatus],
  );

  const toggleSelected = useCallback((bookId: string) => {
    setSelectedBookIds((prev) => {
      const next = new Set(prev);
      if (next.has(bookId)) next.delete(bookId);
      else next.add(bookId);
      return next;
    });
  }, []);

  const onSelectAll = useCallback(() => {
    setSelectedBookIds((prev) => {
      if (prev.size === books.length && books.length > 0) {
        return new Set();
      }
      return new Set(books.map((b) => b.bookId));
    });
  }, [books]);

  const bulk = useCallback(
    (change: (row: BookRow) => void) => {
      for (const row of books) if (selectedBookIds.has(row.bookId)) change(row);
      setBulkShelfPickerOpen(false);
      exitBulkEdit();
    },
    [books, exitBulkEdit, selectedBookIds],
  );

  const selectedDownloads = Array.from(selectedBookIds).filter((id) => downloaded.has(id));

  const bulkDelete = useCallback(() => {
    if (selectedBookIds.size === 0) return;
    const removable = bulkRemovable(books, selectedBookIds);
    const n = removable.length;
    const uploads = selectedBookIds.size - n;
    const kept = "Books you added stay. Use Remove upload under each one.";
    if (n === 0) return Alert.alert("Nothing to remove here", kept);
    Alert.alert(
      `Remove ${count(n, "book")}?`,
      ["They'll be removed from your library. You can re-add them anytime.", uploads ? kept : ""]
        .join(" ")
        .trim(),
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () => bulk((row) => removable.includes(row) && setStatus(row, null)),
        },
      ],
    );
  }, [books, bulk, selectedBookIds, setStatus]);

  const onLongPressShelf = useCallback(
    (shelf: W.Shelf) => {
      Alert.alert(shelf.name, undefined, [
        {
          text: "Delete shelf",
          style: "destructive",
          onPress: () => {
            deleteShelf.fire({ id: shelf.id });
            if (activeShelf.kind === "custom" && activeShelf.shelfId === shelf.id) {
              selectShelf({
                kind: "status",
                status: "reading",
                label: "Reading",
              });
            }
          },
        },
        { text: "Cancel", style: "cancel" },
      ]);
    },
    [activeShelf, deleteShelf, selectShelf],
  );

  const headline = !editMode
    ? "Your shelf."
    : selectedBookIds.size > 0
      ? `${selectedBookIds.size} selected`
      : "Select books";
  const allSelected = selectedBookIds.size === books.length && books.length > 0;
  const action = (label: string, accessibilityLabel: string, onPress: () => void) => (
    <Pressable
      onPress={onPress}
      hitSlop={14}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
    >
      <Text
        style={{
          fontFamily: Fonts.strong,
          fontSize: 16,
          color: colors.textPrimary,
        }}
      >
        {label}
      </Text>
    </Pressable>
  );

  return (
    <Screen>
      <FlatList
        data={books}
        keyExtractor={(row) => row.bookId}
        numColumns={2}
        contentContainerStyle={{ paddingBottom: editMode ? 96 : 24 }}
        columnWrapperStyle={{ paddingHorizontal: 14 }}
        refreshControl={pull}
        ListHeaderComponent={
          <>
            <TabHead headline={headline}>
              {editMode ? (
                <>
                  {action(
                    allSelected ? "None" : "All",
                    allSelected ? "Deselect all books" : "Select all books",
                    onSelectAll,
                  )}
                  {action("Done", "Exit bulk edit mode", exitBulkEdit)}
                </>
              ) : (
                <>
                  {action("Edit", "Edit library", () => setEditMode(true))}
                  {action("Add a book", "Add a book", () => setAddOpen(true))}
                </>
              )}
            </TabHead>
            <ShelfTabs
              activeShelf={activeShelf}
              counts={statuses}
              shelves={shelves}
              onSelectShelf={selectShelf}
              onLongPressShelf={onLongPressShelf}
              onNewShelf={() => setCreateShelfOpen(true)}
            />
            <View className="px-4 py-2" style={{ gap: 6 }}>
              <Pressable
                onPress={() => setSortPickerOpen((v) => !v)}
                accessibilityRole="button"
                accessibilityState={{ expanded: sortPickerOpen }}
                className="flex-row items-center self-start gap-1"
                style={{ minHeight: 44 }}
              >
                <Text
                  style={{
                    fontFamily: Fonts.ui,
                    fontSize: 14,
                    color: colors.textSecondary,
                  }}
                >
                  Sort: {SORT_OPTIONS.find((o) => o.id === sort)!.label}
                </Text>
                <CaretDown color={colors.textSecondary} size={12} />
              </Pressable>
              {sortPickerOpen ? (
                <View className="rounded-lg bg-bg-surface-light dark:bg-bg-surface-dark">
                  {SORT_OPTIONS.map((o) => (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected: o.id === sort }}
                      key={o.id}
                      onPress={() => {
                        setSort(o.id);
                        setSortPickerOpen(false);
                      }}
                      className="px-4 justify-center"
                      style={{ minHeight: 48 }}
                    >
                      <Text
                        style={{
                          fontFamily: o.id === sort ? Fonts.strong : Fonts.ui,
                          fontSize: 15,
                          color: o.id === sort ? colors.brandText : colors.textPrimary,
                        }}
                      >
                        {o.label}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
              <Problem
                error={setBookStatus.error ?? toggleShelfBook.error ?? deleteShelf.error ?? null}
              />
            </View>
          </>
        }
        ListEmptyComponent={
          active.isPending ? (
            <ActivityIndicator color={colors.brandUi} />
          ) : active.isError ? (
            <ErrorState query={active} />
          ) : (
            <LibraryEmptyState activeShelf={activeShelf} />
          )
        }
        renderItem={({ item }) => (
          <LibraryTile
            row={item}
            editMode={editMode}
            selected={selectedBookIds.has(item.bookId)}
            downloaded={downloaded.has(item.bookId)}
            onToggleSelect={() => toggleSelected(item.bookId)}
            onOpen={() => router.push(bookPath({ ...item, id: item.bookId }))}
            onReread={() => {
              setStatus(item, "reading");
              router.push(bookPath({ ...item, id: item.bookId }));
            }}
            onResume={() => setStatus(item, "reading")}
          />
        )}
        ListFooterComponent={
          <View style={{ paddingHorizontal: 16 }}>
            {activeShelf.kind === "status" ? <ShowMore list={library} /> : null}
            <BoughtBooks />
            <View
              className="rounded-lg p-5 mt-4 bg-bg-surface-light dark:bg-bg-surface-dark"
              style={{ gap: 12 }}
            >
              <Title size={32}>Bring your list with you.</Title>
              <Text
                style={{
                  fontFamily: Fonts.ui,
                  fontSize: 16,
                  lineHeight: 23,
                  color: colors.textSecondary,
                }}
              >
                Goodreads and StoryGraph exports come in with your shelves, dates, and ratings.
              </Text>
              <Button quiet wide label="Import a list" onPress={() => router.push("/import")} />
            </View>
          </View>
        }
      />

      {createShelfOpen ? (
        <CreateShelfSheet
          onClose={() => setCreateShelfOpen(false)}
          onCreated={(shelf) => {
            setCreateShelfOpen(false);
            selectShelf({
              kind: "custom",
              shelfId: shelf.id,
              label: shelf.name,
            });
          }}
        />
      ) : null}

      {editMode ? (
        <Screen
          bare
          edges={["bottom"]}
          className="absolute bottom-0 left-0 right-0 bg-bg-base-light dark:bg-bg-base-dark"
        >
          <View className="flex-row items-center justify-around px-2 py-2">
            <BulkActionButton
              Icon={ArrowsLeftRight}
              label="Move"
              onPress={() => setBulkShelfPickerOpen(true)}
              disabled={selectedBookIds.size === 0}
            />
            {activeShelf.kind === "custom" ? (
              <BulkActionButton
                Icon={MinusCircle}
                label="Take off shelf"
                onPress={() =>
                  bulk(({ bookId }) =>
                    toggleShelfBook.fire({
                      shelfId: activeShelf.shelfId,
                      bookId,
                      on: false,
                    }),
                  )
                }
                disabled={selectedBookIds.size === 0}
              />
            ) : null}
            <BulkActionButton
              Icon={DeviceMobileSlash}
              label="Remove download"
              onPress={() => removeDownloads(selectedDownloads, exitBulkEdit)}
              disabled={selectedDownloads.length === 0}
            />
            <BulkActionButton
              Icon={Trash}
              label="Delete"
              onPress={bulkDelete}
              disabled={selectedBookIds.size === 0}
              destructive
            />
            <BulkActionButton Icon={Check} label="Done" onPress={exitBulkEdit} />
          </View>
        </Screen>
      ) : null}

      <BulkShelfPicker
        visible={bulkShelfPickerOpen}
        onClose={() => setBulkShelfPickerOpen(false)}
        onPick={(status) => bulk((row) => setStatus(row, status))}
      />

      {addOpen ? (
        <AddBookSheet
          onClose={() => setAddOpen(false)}
          onBrowse={() => {
            setAddOpen(false);
            router.push("/browse");
          }}
          onUploaded={() => {
            setAddOpen(false);
            selectShelf({
              kind: "status",
              status: "reading",
              label: "Reading",
            });
          }}
          onMatch={(slug) => {
            setAddOpen(false);
            router.push(`/book/${slug}`);
          }}
        />
      ) : null}
    </Screen>
  );
}
