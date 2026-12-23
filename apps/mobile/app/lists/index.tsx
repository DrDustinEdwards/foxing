import { count } from "@foxing/client/read-words";
import { keys, useCreateList, useMyLists } from "@foxing/client";
import type { MyList } from "@foxing/types";
import { useRouter } from "expo-router";
import { Eye, EyeSlash, ListBullets, Plus } from "phosphor-react-native";
import { useState } from "react";
import { ActivityIndicator, FlatList, Pressable, View } from "react-native";
import { ListSheet } from "@/components/lists/list-sheet";
import { BackHeader } from "@/components/ui/back-header";
import { Button } from "@/components/ui/button";
import { CARD } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { ErrorState } from "@/components/ui/error-state";
import { Line } from "@/components/ui/form-parts";
import { usePull } from "@/components/ui/pull-scroll";
import { Screen } from "@/components/ui/screen";
import { useColors } from "@/constants/colors";
import { Fonts } from "@/constants/fonts";

function Row({ l }: { l: MyList }) {
  const colors = useColors();
  const router = useRouter();
  const Audience = l.isPublic ? Eye : EyeSlash;
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => router.push(`/lists/${l.id}`)}
      className={`${CARD} p-4`}
      style={{ gap: 4 }}
    >
      <Line tone="strong" size={15} style={{ fontFamily: Fonts.uiMedium }} numberOfLines={1}>
        {l.title}
      </Line>
      {l.description ? <Line numberOfLines={1}>{l.description}</Line> : null}
      <View className="flex-row items-center" style={{ gap: 6 }}>
        <Audience color={l.isPublic ? colors.info : colors.textTertiary} size={14} />
        <Line tone="dim" size={11}>
          {l.isPublic ? "Public" : "Private"} · {count(l.bookCount, "book")}
        </Line>
      </View>
    </Pressable>
  );
}

export default function MyListsScreen() {
  const colors = useColors();
  const router = useRouter();
  const lists = useMyLists();
  const create = useCreateList();
  const pull = usePull([keys.myLists]);
  const [making, setMaking] = useState(false);

  return (
    <Screen>
      <BackHeader title="My lists">
        <Pressable
          onPress={() => setMaking(true)}
          hitSlop={10}
          className="p-2"
          accessibilityRole="button"
          accessibilityLabel="New list"
        >
          <Plus color={colors.brandUi} size={22} weight="bold" />
        </Pressable>
      </BackHeader>

      {lists.isPending ? (
        <ActivityIndicator color={colors.brandUi} style={{ marginTop: 24 }} />
      ) : !lists.data ? (
        <ErrorState query={lists} />
      ) : (
        <FlatList
          data={lists.data}
          keyExtractor={(l) => l.id}
          renderItem={({ item }) => <Row l={item} />}
          contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 48, gap: 12 }}
          refreshControl={pull}
          ListEmptyComponent={
            <EmptyState
              icon={<ListBullets color={colors.brandSubtleText} size={28} />}
              title="No lists yet."
            >
              <Button label="Make a list" onPress={() => setMaking(true)} />
            </EmptyState>
          }
        />
      )}
      {making ? (
        <ListSheet
          write={create}
          onClose={() => setMaking(false)}
          onSave={(input) =>
            void create.run(input).then((made) => {
              if (!made) return;
              setMaking(false);
              router.push(`/lists/${made.list.id}`);
            })
          }
        />
      ) : null}
    </Screen>
  );
}
