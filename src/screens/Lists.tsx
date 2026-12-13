import { useCallback, useEffect, useState } from "react";
import { Icon } from "../components/Icon";
import { PosterCard } from "../components/PosterCard";
import { backend } from "../lib/backend";
import { imageUrl } from "../lib/tmdb";
import { STATUS_LABEL, type ListInfo, type ListItem } from "../lib/types";
import { useApp } from "../state/AppContext";

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function ListCover({ list, onOpen }: { list: ListInfo; onOpen: () => void }) {
  return (
    <button className="list-card glass" onClick={onOpen}>
      <span className={`list-cover n${Math.min(list.posters.length, 4)}`}>
        {list.posters.length ? (
          list.posters.map((p) => <img key={p} src={imageUrl(p, "w185") ?? ""} alt="" loading="lazy" />)
        ) : (
          <Icon name="list" size={30} />
        )}
      </span>
      <strong>{list.name}</strong>
      <span className="muted-small">
        {list.count} title{list.count === 1 ? "" : "s"}
      </span>
    </button>
  );
}

function NewListCard() {
  const { refreshLists, toast } = useApp();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  if (!open) {
    return (
      <button className="list-card glass new" onClick={() => setOpen(true)}>
        <span className="list-cover n0">
          <Icon name="plus" size={30} />
        </span>
        <strong>New list</strong>
        <span className="muted-small">Halloween, with friends, rewatch…</span>
      </button>
    );
  }
  return (
    <form
      className="list-card glass new editing"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await backend.listCreate(name);
          await refreshLists();
          toast(`Made the list “${name.trim()}”. Add titles from their details.`);
          setName("");
          setOpen(false);
        } catch (err) {
          toast(errorText(err), "error");
        }
      }}
    >
      <input
        className="glass input"
        autoFocus
        maxLength={60}
        placeholder="List name"
        aria-label="List name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => e.key === "Escape" && (e.stopPropagation(), setOpen(false))}
      />
      <div className="row-actions">
        <button type="button" className="btn glass" onClick={() => setOpen(false)}>
          Cancel
        </button>
        <button className="btn accent" disabled={!name.trim()}>
          Create
        </button>
      </div>
    </form>
  );
}

function ListDetail({ list, onBack }: { list: ListInfo; onBack: () => void }) {
  const { refreshLists, toast, openTitle, setSearchOpen, setPickOpen, setPickListId, setAmbient, library } = useApp();
  const [items, setItems] = useState<ListItem[] | null>(null);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(list.name);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const load = useCallback(() => {
    backend.listItems(list.id).then(setItems, (e) => toast(errorText(e), "error"));
  }, [list.id, toast]);
  // Reload when the list or the library changes (e.g. after closing a title sheet).
  useEffect(load, [load, list.count, library]);

  const unwatched = items?.filter((i) => i.status !== "completed" && i.status !== "dropped").length ?? 0;

  return (
    <div className="list-detail">
      <div className="list-head">
        <button className="glass round" aria-label="Back to all lists" onClick={onBack}>
          ‹
        </button>
        {renaming ? (
          <form
            className="rename"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await backend.listRename(list.id, name);
                await refreshLists();
                setRenaming(false);
              } catch (err) {
                toast(errorText(err), "error");
              }
            }}
          >
            <input className="glass input" autoFocus maxLength={60} value={name} aria-label="List name" onChange={(e) => setName(e.target.value)} />
            <button className="btn accent" disabled={!name.trim()}>
              Save
            </button>
            <button type="button" className="btn glass" onClick={() => (setRenaming(false), setName(list.name))}>
              Cancel
            </button>
          </form>
        ) : (
          <h2>
            {list.name} <span className="muted-small">· {list.count} title{list.count === 1 ? "" : "s"}</span>
          </h2>
        )}
        <div className="row-actions">
          <button
            className="btn accent"
            disabled={!unwatched}
            title={unwatched ? "Let Cineverse choose from what you haven't seen on this list" : "Everything on this list is watched"}
            onClick={() => {
              setPickListId(list.id);
              setPickOpen(true);
            }}
          >
            <Icon name="dice" size={16} /> Pick from this list
          </button>
          <button className="btn glass" onClick={() => setSearchOpen(true)} title="Find a title, open it, then tick this list under Your lists">
            <Icon name="plus" size={16} /> Add
          </button>
          {!renaming && (
            <button className="btn glass" onClick={() => setRenaming(true)}>
              Rename
            </button>
          )}
          <button className="btn glass danger" onClick={() => setConfirmDelete(true)}>
            <Icon name="trash" size={15} /> Delete list
          </button>
        </div>
      </div>

      {confirmDelete && (
        <div className="confirm glass" role="alertdialog" aria-label={`Delete the list ${list.name}`}>
          <p>
            <b>Delete the list “{list.name}”?</b> Only the list goes; its titles stay in your library and watchlist.
          </p>
          <div className="confirm-actions">
            <button className="btn glass" onClick={() => setConfirmDelete(false)}>
              Cancel
            </button>
            <button
              className="btn danger-solid"
              onClick={async () => {
                try {
                  await backend.listDelete(list.id);
                  await refreshLists();
                  toast(`Deleted the list “${list.name}”`);
                  onBack();
                } catch (err) {
                  toast(errorText(err), "error");
                }
              }}
            >
              Delete list
            </button>
          </div>
        </div>
      )}

      {items && items.length === 0 && (
        <div className="empty glass">
          <Icon name="list" size={36} />
          <h2>This list is empty</h2>
          <p>Open any movie or series and tick “{list.name}” under Your lists.</p>
          <button className="btn accent" onClick={() => setSearchOpen(true)}>
            <Icon name="search" size={16} /> Find a title
          </button>
        </div>
      )}
      {items && items.length > 0 && (
        <div className="poster-grid">
          {items.map((i) => (
            <PosterCard
              key={i.titleId}
              title={i.title}
              year={i.year}
              mediaType={i.mediaType}
              posterPath={i.posterPath}
              subtitle={[i.rating ? `★ ${i.rating.toFixed(1)}` : null, i.status === "planned" ? (i.year ?? "") : STATUS_LABEL[i.status]].filter(Boolean).join(" · ")}
              onHover={() => setAmbient(imageUrl(i.backdropPath, "w780") ?? imageUrl(i.posterPath, "w342"))}
              onClick={() => openTitle(i)}
              actions={
                <button
                  className="glass round small"
                  title={`Remove from “${list.name}”`}
                  aria-label={`Remove ${i.title} from ${list.name}`}
                  onClick={async () => {
                    try {
                      await backend.listRemoveItem(list.id, i.titleId);
                      await refreshLists();
                      toast(`Removed “${i.title}” from “${list.name}”`, "info", {
                        label: "Undo",
                        run: () => {
                          backend.listAdd(list.id, i).then(refreshLists, (e) => toast(errorText(e), "error"));
                        },
                      });
                    } catch (err) {
                      toast(errorText(err), "error");
                    }
                  }}
                >
                  <Icon name="x" size={14} />
                </button>
              }
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function ListsView() {
  const { lists } = useApp();
  const [openId, setOpenId] = useState<number | null>(null);
  const open = lists.find((l) => l.id === openId);
  if (open) return <ListDetail key={open.id} list={open} onBack={() => setOpenId(null)} />;
  return (
    <div className="list-grid">
      {lists.map((l) => (
        <ListCover key={l.id} list={l} onOpen={() => setOpenId(l.id)} />
      ))}
      <NewListCard />
    </div>
  );
}
