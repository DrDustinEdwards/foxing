import { useJournalPost } from "@foxing/client";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMemo } from "react";
import { View } from "react-native";
import { PostBody, PostImage } from "@/components/journal/post-body";
import { PickScreen } from "@/components/book/pick-screen";
import { dayText, Heading, Line } from "@/components/ui/form-parts";
import { Title } from "@/components/ui/title";
import { postBlocks } from "@/lib/journal-body";

export default function JournalPost() {
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const query = useJournalPost(slug);
  const post = query.data;
  const blocks = useMemo(() => postBlocks(post?.html ?? ""), [post?.html]);
  const facts = post
    ? [
        post.author ? `By ${post.author}` : null,
        post.publishedAt === null ? null : dayText(post.publishedAt),
        post.readingTimeMinutes ? `${post.readingTimeMinutes} min read` : null,
      ].filter((fact) => fact !== null)
    : [];

  return (
    <PickScreen title="Journal" query={query} notFound="This post is not here.">
      {post ? (
        <>
          <Title size={40}>{post.title}</Title>
          {facts.length > 0 ? <Line tone="dim">{facts.join(" · ")}</Line> : null}
          {post.cover ? <PostImage {...post.cover} /> : null}
          <PostBody blocks={blocks} slug={post.slug} />
          {post.series ? (
            <View style={{ gap: 10, marginTop: 24 }}>
              <Heading>{post.series.name}</Heading>
              {post.series.parts.map((part) =>
                part.slug === post.slug ? (
                  <Line key={part.slug} tone="strong" size={15}>
                    {part.title} (this post)
                  </Line>
                ) : (
                  <Line
                    key={part.slug}
                    tone="link"
                    size={15}
                    onPress={() => router.push(`/journal/${part.slug}`)}
                  >
                    {part.title}
                  </Line>
                ),
              )}
            </View>
          ) : null}
        </>
      ) : null}
    </PickScreen>
  );
}
