import { useLayoutEffect, useRef, useState } from "react";
import { BookmarkIcon } from "../../app/shell/icons";
import { normalizeSearchHistory, type SearchHistoryEntry } from "./searchHistory";
const key = "notespace.named-searches.v1";
type Named = { name: string; criteria: SearchHistoryEntry };
function read(): Named[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (Array.isArray(parsed))
      return parsed
        .filter(
          (v) => typeof v?.name === "string" && normalizeSearchHistory([v.criteria]).length,
        )
        .slice(0, 20);
  } catch {
    /* Optional preferences. */
  }
  return [];
}
export function NamedSearches({
  zh,
  criteria,
  apply,
  available,
}: {
  zh: boolean;
  criteria: Omit<SearchHistoryEntry, "lastUsedAt">;
  apply: (entry: SearchHistoryEntry) => void;
  available: (path: string) => boolean;
}) {
  const [items, setItems] = useState(read);
  const [name, setName] = useState<string | null>(null);
  const [failure, setFailure] = useState(false);
  const group = useRef<HTMLDivElement>(null);
  const create = useRef<HTMLButtonElement>(null);
  const editing = useRef(false);
  useLayoutEffect(() => {
    if (editing.current && name === null) {
      // At the 20-item limit the add button is replaced by the saved item.
      (
        create.current ?? group.current?.querySelector<HTMLButtonElement>("button:enabled")
      )?.focus({ preventScroll: true });
    }
    editing.current = name !== null;
  }, [name]);
  function update(next: Named[]) {
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setItems(next);
      setName(null);
      setFailure(false);
    } catch {
      setFailure(true);
    }
  }
  const duplicate = items.some((v) => v.name === name?.trim());
  const save = () => {
    if (name?.trim() && !duplicate && items.length < 20 && criteria.query.trim())
      update([
        { name: name.trim(), criteria: { ...criteria, lastUsedAt: Date.now() } },
        ...items,
      ]);
  };
  return (
    <div ref={group} className="named-searches">
      {!!items.length && <h3>{zh ? "已收藏" : "Saved"}</h3>}
      {items.map(({ name, criteria: c }) => (
        <div key={name}>
          <button
            type="button"
            aria-description={c.query + (c.scopePath ? " · " + c.scopePath : "")}
            disabled={!!c.scopePath && !available(c.scopePath)}
            onClick={() => apply(c)}
          >
            {name}
          </button>
          <button
            type="button"
            aria-label={(zh ? "取消收藏 " : "Remove ") + name}
            onClick={() => update(items.filter((v) => v.name !== name))}
          >
            ×
          </button>
        </div>
      ))}
      {name === null ? (
        criteria.query.trim() &&
        items.length < 20 && (
          <button ref={create} type="button" onClick={() => setName("")}>
            <BookmarkIcon width={14} height={14} />
            {zh ? "收藏搜索" : "Save search"}
          </button>
        )
      ) : (
        <div className="named-searches__editor">
          <input
            autoFocus
            aria-label={zh ? "搜索名称" : "Search name"}
            aria-invalid={duplicate}
            placeholder={zh ? "搜索名称" : "Search name"}
            maxLength={40}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || e.keyCode === 229) return;
              if (e.key === "Enter" || e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                if (e.key === "Enter") save();
                else setName(null);
              }
            }}
          />
          <button
            type="button"
            disabled={!name.trim() || !criteria.query.trim() || duplicate}
            onClick={save}
          >
            {zh ? "收藏" : "Save"}
          </button>
          <button type="button" onClick={() => setName(null)}>
            {zh ? "取消" : "Cancel"}
          </button>
          {duplicate && (
            <span role="status">
              {zh ? "名称已使用，请换一个" : "Name in use. Choose another."}
            </span>
          )}
        </div>
      )}
      {failure && <span role="alert">{zh ? "未能保存搜索" : "Unable to save search"}</span>}
    </div>
  );
}
