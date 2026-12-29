import { noteStem } from "./workspaceFileName";

export function NoteName({
  name,
  ambiguous,
  keepTail,
}: {
  name: string;
  ambiguous: ReadonlySet<string>;
  keepTail?: boolean;
}) {
  const title = noteStem(name);
  const fullName =
    title === name ||
    !title.trim() ||
    name.startsWith(".") ||
    /\.(md|markdown)$/iu.test(title) ||
    ambiguous.has(title.trim().toLowerCase());
  const label = fullName ? name : title;
  const tail = keepTail && label.match(/^(.{5,})([\p{L}\p{N}_-]{4})$/u);
  if (!tail && fullName) return name;
  return (
    <>
      {tail ? (
        <>
          <span className="note-start">{tail[1]}</span>
          <span className="note-tail">{tail[2]}</span>
        </>
      ) : (
        label
      )}
      {!fullName && <span className="note-extension">{name.slice(title.length)}</span>}
    </>
  );
}
