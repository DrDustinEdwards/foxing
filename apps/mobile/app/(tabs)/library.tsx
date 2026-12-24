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
import { useDownloads } from "@/lib/use-downloads";
import {
  Plus,
  CaretDown,
  Check,
  DeviceMobileSlash,
  MinusCircle,
  Trash,
  ArrowsLeftRight,
  PencilSimple,
} from "phosphor-react-native";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";
import { ErrorState } from "@/components/ui/error-state";
import { Heading, Problem, ShowMore } from "@/components/ui/form-parts";
import { usePull } from "@/components/ui/pull-scroll";
import { ShelfTabs } from "@/components/library/shelf-tabs";
import { LibraryEmptyState } from "@/components/library/library-empty-state";
import { AddBookSheet } from "@/components/library/add-book-sheet";
import { BoughtBooks } from "@/components/library/bought-books";
import { LibraryRow } from "@/components/library/library-row";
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
  const [fabOpen, setFabOpen] = useState(false);

  const [editMode, setEditMode] = useState(false);
  const [selectedBookIds, setSelectedBookIds] = useState<Set<string>>(new Set());
  const [bulkShelfPickerOpen, setBulkShelfPickerOpen] = useState(false);

  const books = useMemo<BookRow[]>(() => {
    if (activeShelf.kind === "status")
      return library.data?.pages.flatMap((page) => page.books) ?? [];
    return (customShelf.data?.books ?? [])
      .map(({ id, ...b }) => ({ ...b, bookId: id, status: statuses?.[id] ?? null }))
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
      setBookStatus.fire({ bookId: row.bookId, status, book: { ...row, id: row.bookId } }),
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
    const n = selectedBookIds.size;
    if (n === 0) return;
    Alert.alert(
      `Remove ${count(n, "book")}?`,
      "They'll be removed from your library. You can re-add them anytime.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () => bulk((row) => setStatus(row, null)),
        },
      ],
    );
  }, [bulk, selectedBookIds, setStatus]);

  const onLongPressShelf = useCallback(
    (shelf: W.Shelf) => {
      Alert.alert(shelf.name, undefined, [
        {
          text: "Delete shelf",
          style: "destructive",
          onPress: () => {
            deleteShelf.fire({ id: shelf.id });
            if (activeShelf.kind === "custom" && activeShelf.shelfId === shelf.id) {
              selectShelf({ kind: "status", status: "reading", label: "Reading" });
            }
          },
        },
        { text: "Cancel", style: "cancel" },
      ]);
    },
    [activeShelf, deleteShelf, selectShelf],
  );

  return (
    <Screen>
      <View className="flex-row items-center justify-between px-4 pt-2 pb-3">
        <Heading size={22}>
          {!editMode
            ? "Library"
            : selectedBookIds.size > 0
              ? `${selectedBookIds.size} selected`
              : "Select books"}
        </Heading>
        <View className="flex-row items-center" style={{ gap: 12 }}>
          {editMode ? (
            <Pressable
              onPress={onSelectAll}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={
                selectedBookIds.size === books.length && books.length > 0
                  ? "Deselect all books"
                  : "Select all books"
              }
            >
              <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 13, color: colors.brandText }}>
                {selectedBookIds.size === books.length && books.length > 0 ? "None" : "All"}
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => (editMode ? exitBulkEdit() : setEditMode(true))}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={editMode ? "Exit bulk edit mode" : "Edit library"}
            className="flex-row items-center"
            style={{ gap: 4 }}
          >
            {!editMode ? <PencilSimple color={colors.textPrimary} size={14} /> : null}
            <Text style={{ fontFamily: Fonts.uiMedium, fontSize: 13, color: colors.textPrimary }}>
              {editMode ? "Done" : "Edit"}
            </Text>
          </Pressable>
        </View>
      </View>

      {/* Shelf tabs, horizontal scroll across statuses + custom shelves + new */}
      <ShelfTabs
        activeShelf={activeShelf}
        shelves={shelves}
        onSelectShelf={selectShelf}
        onLongPressShelf={onLongPressShelf}
        onNewShelf={() => setCreateShelfOpen(true)}
      />

      <View className="flex-row items-center px-4 pt-2 pb-1 gap-2">
        <Pressable
          onPress={() => setSortPickerOpen((v) => !v)}
          accessibilityRole="button"
          accessibilityState={{ expanded: sortPickerOpen }}
          className="flex-row items-center gap-1 px-3 py-1 rounded-full border"
          style={{ borderColor: colors.borderSubtle }}
        >
          <Text style={{ fontFamily: Fonts.ui, fontSize: 12, color: colors.textSecondary }}>
            Sort: {SORT_OPTIONS.find((o) => o.id === sort)!.label}
          </Text>
          <CaretDown color={colors.textTertiary} size={10} />
        </Pressable>
      </View>

      {sortPickerOpen ? (
        <View className="mx-4 mt-1 rounded-xl border bg-bg-surface-light dark:bg-bg-surface-dark border-border-subtle-light dark:border-border-subtle-dark">
          {SORT_OPTIONS.map((o) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: o.id === sort }}
              key={o.id}
              onPress={() => {
                setSort(o.id);
                setSortPickerOpen(false);
              }}
              className="px-3 py-2"
              style={{
                borderTopWidth: o.id === SORT_OPTIONS[0].id ? 0 : 1,
                borderTopColor: colors.borderSubtle,
              }}
            >
              <Text
                style={{
                  fontFamily: o.id === sort ? Fonts.uiMedium : Fonts.ui,
                  fontSize: 13,
                  color: o.id === sort ? colors.brandText : colors.textPrimary,
                }}
              >
                {o.label}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      <FlatList
        data={books}
        keyExtractor={(row) => row.bookId}
        contentContainerStyle={{ padding: 16, paddingBottom: 96 }}
        refreshControl={pull}
        ListHeaderComponent={
          <Problem
            error={setBookStatus.error ?? toggleShelfBook.error ?? deleteShelf.error ?? null}
          />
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
          <LibraryRow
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
          <>
            {activeShelf.kind === "status" ? <ShowMore list={library} /> : null}
            <BoughtBooks />
          </>
        }
      />

      {createShelfOpen ? (
        <CreateShelfSheet
          onClose={() => setCreateShelfOpen(false)}
          onCreated={(shelf) => {
            setCreateShelfOpen(false);
            selectShelf({ kind: "custom", shelfId: shelf.id, label: shelf.name });
          }}
        />
      ) : null}

      {/* Hidden in edit mode: the bar of bulk actions is there. */}
      {!editMode ? (
        <Pressable
          onPress={() => setFabOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Add a book"
          style={{
            position: "absolute",
            right: 18,
            bottom: 24,
            width: 52,
            height: 52,
            borderRadius: 26,
            backgroundColor: colors.brandUi,
            alignItems: "center",
            justifyContent: "center",
            shadowColor: "#000",
            shadowOpacity: 0.18,
            shadowRadius: 12,
            shadowOffset: { width: 0, height: 4 },
            elevation: 6,
          }}
        >
          <Plus color={colors.textOnBrand} size={22} weight="bold" />
        </Pressable>
      ) : null}

      {editMode ? (
        <Screen
          bare
          edges={["bottom"]}
          className="absolute bottom-0 left-0 right-0 bg-bg-elevated-light dark:bg-bg-elevated-dark border-t border-border-subtle-light dark:border-border-subtle-dark"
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
                    toggleShelfBook.fire({ shelfId: activeShelf.shelfId, bookId, on: false }),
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

      {fabOpen ? (
        <AddBookSheet
          onClose={() => setFabOpen(false)}
          onBrowse={() => {
            setFabOpen(false);
            router.push("/browse");
          }}
          onMatch={(slug) => {
            setFabOpen(false);
            router.push(`/book/${slug}`);
          }}
        />
      ) : null}
    </Screen>
  );
}
