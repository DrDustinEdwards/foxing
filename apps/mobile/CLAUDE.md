# Mobile App Rules

Expo React Native reader. Expo SDK 58, New Architecture enabled,
RN 0.88. Reader runs react-native-readium 5.3.0.

## Styling

Layout, surfaces, and borders are NativeWind classes; text and anything that
changes with state is an inline style, with `useColors()` and `Fonts`. Never
`StyleSheet.create`. Tokens live once, in `constants/palette.js` and
`constants/fonts.js`; `tailwind.config.js` reads the same two. Flexbox and
percentages size the page; covers, cards, icons, and bars have fixed sizes.
Links are typed: a path a function builds is an `Href`, never `as never`.

## Layout primitives

Every screen uses `<Screen>` (`components/ui/screen.tsx`) but the reader
(`app/reader/[id].tsx`), whose page runs edge to edge under its own bars; all sheets use
`<SheetScaffold>` (`components/ui/sheet-scaffold.tsx`). Keyboard handling is
`react-native-keyboard-controller` only (`KeyboardProvider` is mounted at the
app root). Never hand-roll `SafeAreaView`/`edges`/`KeyboardAvoidingView` or
manual `useSafeAreaInsets` padding in a screen or sheet: the primitives own
the safe-area insets and the single keyboard layer. Never nest a `ScrollView`
inside `SheetScaffold` (its `KeyboardAwareScrollView` is the only scroller; pass
`scroll={false}` for fixed content).

## Data layer

Every read and write goes through the Worker's `/api/v1` with the shared
`@foxing/client` hooks (TanStack Query), the same ones the web app uses; `lib/api.ts`
is the one connection (Better Auth's Expo client, the query client, the offline sync
queue). Writes patch the cache optimistically. What the phone keeps for a reader goes
under `readerKey()`; sign-out clears all of the app's storage but `PHONE_KEYS`. Reader writes that must survive being
offline (progress, sessions, highlights, words) go through `queueWrite` and
`/api/v1/sync`. Shelf status (`useSetBookStatus`) is queued too: the app's provider hands the hook
`queueShelfStatus`, which sends it as a `user_book` op, and the server stamps and announces it like `PUT /library/:bookId`. A screen with no API behind it is removed, not stubbed.

All AI goes through `/api/v1/companion` (`useCompanion`). Never call the Anthropic API
from the app; the key stays on the server.

## Builds

EAS only: Dustin watches the dashboard. Don't poll long-running cloud
builds from this session.
