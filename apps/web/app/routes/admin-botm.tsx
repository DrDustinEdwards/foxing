import { NativeSelect } from "capsomer/react/select-native";
import { MONTH_NAMES, monthText } from "@foxing/client";
import { adminRepo } from "@foxing/core";
import { useState } from "react";
import { useRevalidator } from "react-router";
import { AdminCard, AdminShell } from "~/components/admin/admin-shell";
import {
  AdminButton,
  useAdminAction,
  AdminList,
  AdminRow,
  AdminField,
} from "~/components/admin/admin-form";
import { FormError } from "~/components/ui";
import { BookPicker } from "~/components/admin/book-picker";
import { DeleteButton } from "~/components/admin/confirm-change";
import { requireAdmin, adminPage } from "~/lib/admin.server";
import type { Route } from "./+types/admin-botm";
import { noindexPageMeta } from "~/lib/seo";
import "~/styles/admin.css";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db } = await requireAdmin(context, request);
  return adminPage(request, (page) => adminRepo.listBotmAdmin(db, page));
}

export function meta() {
  return noindexPageMeta("Admin · Book of the Month | Foxing");
}

export default function AdminBotm({ loaderData }: Route.ComponentProps) {
  const revalidator = useRevalidator();
  const reload = () => revalidator.revalidate();

  return (
    <AdminShell title="Book of the Month">
      <div className="cap-stack" data-gap="6">
        <CreateBotm onDone={() => void reload()} />
        <AdminList list={loaderData} title="Scheduled picks" empty="No picks yet.">
          {(r) => <BotmRow key={r.id} row={r} onDone={() => void reload()} />}
        </AdminList>
      </div>
    </AdminShell>
  );
}

function CreateBotm({ onDone }: { onDone: () => void }) {
  const [year, setYear] = useState(() => String(new Date().getUTCFullYear()));
  const [month, setMonth] = useState(() => new Date().getUTCMonth() + 1);
  const [book, setBook] = useState<{ id: string; title: string; author: string } | null>(null);
  const [category, setCategory] = useState("");
  const [curatorNote, setCuratorNote] = useState("");
  const [publish, setPublish] = useState(false);
  const { pending, error, setError, run } = useAdminAction({ onDone });

  async function create() {
    if (!book) {
      setError("Pick a book for the month.");
      return;
    }
    const result = await run(
      "/botm",
      {
        body: {
          bookId: book.id,
          year: Number(year),
          month,
          category: category.trim() || null,
          curatorNote: curatorNote.trim() || null,
          isPublished: publish,
        },
      },
      "Could not create the pick",
    );
    if (result) {
      setBook(null);
      setCategory("");
      setCuratorNote("");
      setPublish(false);
    }
  }

  return (
    <AdminCard title="New pick">
      <div className="cap-stack">
        <div className="fx-admin-botm-grid">
          <label className="cap-field">
            <span className="fx-label">Month</span>
            <NativeSelect
              data-fill="ground"
              value={String(month)}
              onChange={(e) => setMonth(Number(e.target.value))}
              options={MONTH_NAMES.map((m, i) => ({ value: String(i + 1), label: m }))}
            />
          </label>
          <AdminField label="Year" type="number" value={year} onChange={setYear} />
        </div>
        <BookPicker
          label="Book"
          selected={book}
          onPick={(b) => setBook(b ? { id: b.id, title: b.title, author: b.author } : null)}
        />
        <AdminField label="Category (optional)" value={category} onChange={setCategory} />
        <AdminField
          label="Curator note (optional)"
          value={curatorNote}
          onChange={setCuratorNote}
          rows={3}
        />
        <label
          className="cap-text cap-cluster"
          data-size="small"
          data-tone="muted"
          data-face="ui"
          data-gap="3"
        >
          <input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} />
          Publish immediately
        </label>
        <AdminButton variant="primary" pending={pending} onClick={() => void create()}>
          {pending ? "Creating..." : "Create pick"}
        </AdminButton>
        <FormError error={error} />
      </div>
    </AdminCard>
  );
}

function BotmRow({
  row,
  onDone,
}: {
  row: Route.ComponentProps["loaderData"]["rows"][number];
  onDone: () => void;
}) {
  const { pending, error, run } = useAdminAction({ onDone });

  return (
    <AdminRow
      title={
        <>
          {monthText(row.year, row.month)}
          {row.isPublished ? (
            <span className="badge ml-2">Live</span>
          ) : (
            <span className="badge badge-quiet ml-2">Draft</span>
          )}
        </>
      }
      meta={<>{row.bookTitle ? `${row.bookTitle} by ${row.bookAuthor}` : "No book attached"}</>}
      actions={
        <>
          <AdminButton
            pending={pending}
            onClick={() =>
              void run(
                `/botm/${row.id}/publish`,
                { body: { on: !row.isPublished } },
                "Could not update",
              )
            }
          >
            {row.isPublished ? "Unpublish" : "Publish"}
          </AdminButton>
          <DeleteButton
            path={`/botm/${row.id}`}
            name={`the ${monthText(row.year, row.month)} pick`}
            onDone={onDone}
          />
        </>
      }
    >
      <FormError error={error} />
    </AdminRow>
  );
}

export const handle = { hydrate: true };
