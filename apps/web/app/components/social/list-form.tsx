import { useCreateList, useDeleteList, useUpdateList } from "@foxing/client";
import { useState } from "react";
import { useNavigate } from "react-router";
import { RemoveButton } from "~/components/remove-button";
import { FormError } from "~/components/ui";
import { useHydrated } from "capsomer/react/hooks";

export function RemoveList({ id, title }: { id: string; title: string }) {
  const navigate = useNavigate();
  const { run, pending, error } = useDeleteList();

  async function remove() {
    const removed = await run({ id });
    if (removed) void navigate("/lists", { replace: true });
    return removed;
  }

  return (
    <div className="cap-stack" data-gap="3" data-align="start">
      <RemoveButton
        title={`Remove the list ${title}?`}
        body="Its books stay in your library. This cannot be undone."
        className="cap-btn"
        disabled={pending}
        remove={remove}
      >
        Remove this list
      </RemoveButton>
      <FormError error={error} />
    </div>
  );
}

export function ListForm({
  mode,
  listId,
  redirectTo,
  initial,
}: {
  mode: "create" | "edit";
  listId?: string;
  redirectTo: string;
  initial?: { title: string; description: string | null; isPublic: boolean };
}) {
  const navigate = useNavigate();
  const hydrated = useHydrated();
  const create = useCreateList();
  const update = useUpdateList();
  const { error, pending } = mode === "create" ? create : update;
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [isPublic, setIsPublic] = useState(initial?.isPublic ?? true);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const body = {
      title: title.trim(),
      description: description.trim() === "" ? null : description.trim(),
      isPublic,
    };
    if (mode === "create") {
      const r = await create.run(body);
      if (r) void navigate(`/lists/${r.list.id}`, { replace: true });
    } else if (await update.run({ id: listId ?? "", ...body })) {
      void navigate(redirectTo, { replace: true });
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} className="cap-stack" data-gap="6">
      <label className="cap-stack" data-gap="3">
        <span className="group-label">Title</span>
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          required
          maxLength={200}
          placeholder="Books that broke my heart"
          className="cap-input py-2"
        />
      </label>

      <label className="cap-stack" data-gap="3">
        <span className="group-label">Description</span>
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={4}
          className="cap-input py-2"
        />
      </label>

      <label
        className="cap-text cap-cluster"
        data-size="small"
        data-tone="muted"
        data-face="ui"
        data-gap="3"
      >
        <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
        Make this list public
      </label>

      <FormError error={error} />

      <div className="cap-cluster" data-gap="4">
        <button
          type="submit"
          disabled={pending || !hydrated || title.trim() === ""}
          className="cap-btn"
          data-variant="primary"
        >
          {pending ? "Saving..." : mode === "create" ? "Create list" : "Save changes"}
        </button>
        <button
          type="button"
          onClick={() => void navigate(redirectTo)}
          className="fx-ui fx-list-form-btn"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
