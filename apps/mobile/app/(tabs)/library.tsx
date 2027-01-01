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
import { useLocalSearchParams, useRouter } from "expo-router";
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
import { confirmAct, Problem, ShowMore } from "@/components/ui/form-parts";
import { usePull } from "@/components/ui/pull-scroll";
import { ShelfTabs } from "@/components/library/shelf-tabs";
import { LibraryEmptyState } from "@/components/library/library-empty-state";
import { AddBookSheet } from "@/components/library/add-book-sheet";
import { BoughtBooks } from "@/components/library/bought-books";
import { LibraryTile } from "@/components/library/library-tile";
import { TabHead } from "@/components/ui/tab-head";
import { Title } from "@/components/ui/title";
import { Button } from "@/components/ui/button";
import { CARD } from "@/components/ui/card";
import {
  BulkActionButton,
  BulkShelfPicker,
  confirmTakeOff,
} from "@/components/library/bulk-actions";
import { CreateShelfSheet } from "@/components/library/create-shelf-sheet";
import {
  type BookRow,
  SORT_OPTIONS,
  type SortKey,
  STATUS_SHELVES,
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
  // In the address, so another screen can open the shelf it means: a status, or the id of a shelf the reader made.
  const { shelf = "reading" } = useLocalSearchParams<{ shelf?: string }>();
  const shelfStatus = STATUS_SHELVES.find((s) => s.status === shelf)?.status ?? null;
  const customShelf = useShelf(shelfStatus ? "" : shelf);
  const [createShelfOpen, setCreateShelfOpen] = useState(false);
  const [sort, setSort] = useState<SortKey>("updated");
  const [sortPickerOpen, setSortPickerOpen] = useState(false);
  // A shelf the reader made brings its own books, so no status shelf is asked for under it.
  const library = useLibrary(shelfStatus ?? "reading", { sort, enabled: !!shelfStatus });
  const statuses = useBookStatuses().data;
  const [addOpen, setAddOpen] = useState(false);

  // The shelf being edited: another one opened leaves the edit, so a selection never carries over.
  const [editing, setEditing] = useState<string | null>(null);
  const editMode = editing === shelf;
  const [selectedBookIds, setSelectedBookIds] = useState<Set<string>>(new Set());
  const [bulkShelfPickerOpen, setBulkShelfPickerOpen] = useState(false);

  const books = useMemo<BookRow[]>(() => {
    if (shelfStatus) return library.data?.pages.flatMap((page) => page.books) ?? [];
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
  }, [shelfStatus, library.data, customShelf.data, statuses, sort]);
  const active = shelfStatus ? library : customShelf;

  const exitBulkEdit = useCallback(() => {
    setEditing(null);
    setSelectedBookIds(new Set());
  }, []);

  const selectShelf = useCallback(
    (next: string) => {
      router.setParams({ shelf: next });
      exitBulkEdit();
    },
    [exitBulkEdit, router],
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

  const onSelectAll = useCallback(async () => {
    if (selectedBookIds.size === books.length && books.length > 0)
      return setSelectedBookIds(new Set());
    let all: { bookId: string }[] = books;
    // All means the whole shelf, so the pages not asked for yet are fetched first.
    if (shelfStatus && library.hasNextPage) {
      if (library.isFetchingNextPage) return;
      let got = await library.fetchNextPage();
      while (got.hasNextPage && !got.isError) got = await library.fetchNextPage();
      if (got.isError)
        return Alert.alert("Not all selected", "The whole shelf could not be loaded. Try again.");
      all = got.data?.pages.flatMap((page) => page.books) ?? [];
    }
    setSelectedBookIds(new Set(all.map((b) => b.bookId)));
  }, [books, library, selectedBookIds, shelfStatus]);

  // The edit closes at once; a book whose change fails is picked again, and said.
  const bulk = useCallback(
    (change: (row: BookRow) => Promise<unknown>) => {
      const picked = books.filter((row) => selectedBookIds.has(row.bookId));
      setBulkShelfPickerOpen(false);
      exitBulkEdit();
      void Promise.all(picked.map(change)).then((done) => {
        const failed = picked.filter((_, i) => done[i] === undefined);
        if (failed.length === 0) return;
        setEditing(shelf);
        setSelectedBookIds(new Set(failed.map((row) => row.bookId)));
        Alert.alert(
          "Not all changed",
          `${count(failed.length, "book")} could not be changed. Try again with what is still selected.`,
        );
      });
    },
    [books, exitBulkEdit, selectedBookIds, shelf],
  );

  const changeStatus = useCallback(
    (row: BookRow, status: W.ShelfStatus | null) =>
      setBookStatus.run({ bookId: row.bookId, status, book: { ...row, id: row.bookId } }),
    [setBookStatus],
  );

  const selectedDownloads = Array.from(selectedBookIds).filter((id) => downloaded.has(id));

  const bulkTakeOff = useCallback(() => {
    const removable = bulkRemovable(books, selectedBookIds);
    const kept = "Books you added stay. Use Remove upload under each one.";
    if (removable.length === 0) return Alert.alert("Nothing to take off here", kept);
    confirmTakeOff(
      count(removable.length, "book"),
      () => bulk(async (row) => (removable.includes(row) ? changeStatus(row, null) : row)),
      removable.length < selectedBookIds.size ? [kept] : [],
    );
  }, [books, bulk, changeStatus, selectedBookIds]);

  const onLongPressShelf = ({ id, name }: W.Shelf) =>
    confirmAct({
      title: `Delete ${name}?`,
      body: ["The books on it stay in your library."],
      action: "Delete shelf",
      cancelLabel: "Keep it",
      destructive: true,
      perform: () => {
        deleteShelf.fire({ id });
        if (shelf === id) selectShelf("reading");
      },
    });

  const headline = !editMode
    ? "Library"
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
                // Done is in the bar at the bottom, with the rest of what can be done to the picked books.
                action(
                  library.isFetchingNextPage ? "Loading…" : allSelected ? "None" : "All",
                  allSelected ? "Deselect all books" : "Select all books",
                  () => void onSelectAll(),
                )
              ) : (
                <>
                  {action("Edit", "Edit library", () => {
                    setSelectedBookIds(new Set());
                    setEditing(shelf);
                  })}
                  {action("Add a book", "Add a book", () => setAddOpen(true))}
                </>
              )}
            </TabHead>
            <ShelfTabs
              activeShelf={shelf}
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
                <View className={CARD}>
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
            <LibraryEmptyState status={shelfStatus} />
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
            {shelfStatus ? <ShowMore list={library} /> : null}
            <BoughtBooks />
            <View className={`${CARD} p-5 mt-4`} style={{ gap: 12 }}>
              <Title size={24}>Bring your list with you</Title>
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
            selectShelf(shelf.id);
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
            {shelfStatus ? null : (
              <BulkActionButton
                Icon={MinusCircle}
                label="Take off this shelf"
                onPress={() =>
                  bulk(({ bookId }) => toggleShelfBook.run({ shelfId: shelf, bookId, on: false }))
                }
                disabled={selectedBookIds.size === 0}
              />
            )}
            <BulkActionButton
              Icon={DeviceMobileSlash}
              label="Remove download"
              onPress={() => removeDownloads(selectedDownloads, exitBulkEdit)}
              disabled={selectedDownloads.length === 0}
            />
            <BulkActionButton
              Icon={Trash}
              label="Take off my shelves"
              onPress={bulkTakeOff}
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
        shelves={shelves.filter((s) => s.id !== shelf)}
        onMove={(status) =>
          bulk(async (row) => (row.status === status ? row : changeStatus(row, status)))
        }
        onAdd={(shelfId) =>
          bulk(({ bookId }) => toggleShelfBook.run({ shelfId, bookId, on: true }))
        }
      />

      {addOpen ? (
        <AddBookSheet
          onClose={() => setAddOpen(false)}
          onBrowse={() => {
            setAddOpen(false);
            router.push("/browse");
          }}
          onSearch={(title) => {
            setAddOpen(false);
            router.push({ pathname: "/search", params: { q: title } });
          }}
          onUploaded={() => {
            setAddOpen(false);
            selectShelf("reading");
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
