import { adminRepo } from "@foxing/core";
import { bookDate } from "@foxing/client/book-date";
import { useState } from "react";
import { useRevalidator } from "react-router";
import { AdminShell } from "~/components/admin/admin-shell";
import {
  AdminButton,
  useAdminAction,
  AdminList,
  AdminRow,
  AdminSearch,
  AdminField,
} from "~/components/admin/admin-form";
import { FormError } from "~/components/ui";
import { useAdminChange } from "~/components/admin/confirm-change";
import { requireAdmin, adminPage } from "~/lib/admin.server";
import type { Route } from "./+types/admin-books";
import { noindexPageMeta } from "~/lib/seo";
import "~/styles/admin.css";

export async function loader({ context, request }: Route.LoaderArgs) {
  const { db } = await requireAdmin(context, request);
  return adminPage(request, (page) => adminRepo.listBooksAdmin(db, page));
}

export function meta() {
  return noindexPageMeta("Admin · Books | Foxing");
}

export const handle = { hydrate: true };

export default function AdminBooks({ loaderData }: Route.ComponentProps) {
  const revalidator = useRevalidator();
  const reload = () => revalidator.revalidate();

  return (
    <AdminShell title="Books">
      <div className="cap-stack" data-gap="6">
        <AdminSearch q={loaderData.q} label="Title or author" />
        <AdminList list={loaderData} empty="No books match this search.">
          {(b) => <BookRow key={b.id} book={b} onDone={() => void reload()} />}
        </AdminList>
      </div>
    </AdminShell>
  );
}

function BookRow({
  book,
  onDone,
}: {
  book: Route.ComponentProps["loaderData"]["rows"][number];
  onDone: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [reason, setReason] = useState("");
  const { pending, error, run } = useAdminAction({ onDone });
  const close = useAdminChange({
    onDone() {
      setWithdrawing(false);
      onDone();
    },
  });
  const closeWith = (action: "withdraw" | "close-page", label: string) =>
    void close.request({
      path: `/releases/${book.id}/${action}`,
      body: { reason: reason.trim() || undefined },
      label,
    });

  return (
    <AdminRow
      title={
        <>
          {book.title}
          {book.isStaffPick ? <span className="badge ml-2">Featured</span> : null}
        </>
      }
      meta={
        <>
          {book.author}
          {bookDate(book) ? ` · ${bookDate(book)}` : ""} · {book.sourceType}
        </>
      }
      actions={
        <>
          <AdminButton pending={pending} onClick={() => setEditing((v) => !v)}>
            {editing ? "Close" : "Edit metadata"}
          </AdminButton>
          {book.sourceType === "release" ? (
            <AdminButton pending={pending} onClick={() => setWithdrawing((v) => !v)}>
              {withdrawing ? "Close" : "Withdraw"}
            </AdminButton>
          ) : null}
          <AdminButton
            pending={pending}
            onClick={() =>
              void run(
                `/books/${book.id}/staff-pick`,
                { body: { on: !book.isStaffPick } },
                "Could not update",
              )
            }
          >
            {book.isStaffPick ? "Unfeature" : "Feature"}
          </AdminButton>
        </>
      }
    >
      {editing ? <BookEdit book={book} onDone={onDone} /> : null}
      {withdrawing ? (
        // A writer's book: closes its files to every reader at once.
        <div className="cap-stack" data-gap="3">
          <AdminField label="Reason" value={reason} onChange={setReason} />
          <div>
            <AdminButton
              variant="danger"
              pending={close.pending}
              onClick={() => closeWith("withdraw", "Close it to all readers")}
            >
              Close it to all readers
            </AdminButton>
            <AdminButton
              variant="danger"
              pending={close.pending}
              onClick={() => closeWith("close-page", "Close the writer's whole page")}
            >
              Close the writer's whole page
            </AdminButton>
          </div>
        </div>
      ) : null}
      <FormError error={error ?? close.error} />
      {close.dialog}
    </AdminRow>
  );
}

function BookEdit({
  book,
  onDone,
}: {
  book: Route.ComponentProps["loaderData"]["rows"][number];
  onDone: () => void;
}) {
  const [title, setTitle] = useState(book.title);
  const [author, setAuthor] = useState(book.author);
  const [publicationYear, setPublicationYear] = useState(
    book.publicationYear != null ? String(book.publicationYear) : "",
  );
  const [publisher, setPublisher] = useState(book.publisher ?? "");
  const [description, setDescription] = useState(book.description ?? "");
  const { pending, error, run } = useAdminAction({ onDone });

  async function save() {
    const year = publicationYear.trim();
    await run(
      `/books/${book.id}`,
      {
        method: "PATCH",
        body: {
          title: title.trim(),
          author: author.trim(),
          publicationYear: year ? Number(year) : null,
          publisher: publisher.trim() || null,
          description: description.trim() || null,
        },
      },
      "Could not save the book",
    );
  }

  return (
    <div className="fx-admin-books-card">
      <div className="fx-admin-books-grid">
        <AdminField label="Title" value={title} onChange={setTitle} />
        <AdminField label="Author" value={author} onChange={setAuthor} />
        <AdminField
          label="Publication year"
          value={publicationYear}
          onChange={setPublicationYear}
          type="number"
        />
        <AdminField label="Publisher" value={publisher} onChange={setPublisher} />
      </div>
      <AdminField label="Description" value={description} onChange={setDescription} rows={4} />
      <AdminButton variant="primary" pending={pending} onClick={() => void save()}>
        {pending ? "Saving..." : "Save"}
      </AdminButton>
      <FormError error={error} />
    </div>
  );
}
