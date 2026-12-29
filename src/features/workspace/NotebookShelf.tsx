import type { RememberedFile } from "./workspaceHistory";
import type { CoverStyle } from "../../app/settings/model";
import { parentCaptions } from "./quickCandidates";
import { NoteName } from "./NoteName";
import { ambiguousNoteNames } from "./workspaceFileName";
import "./NotebookShelf.css";

export function BookCover({
  index,
  design = "gallery",
}: {
  index: number;
  design?: CoverStyle;
}) {
  const horizon = [
    ["#b7cdf4", "#fff6d2", "#8395c2", "#434878", "#2f355b"],
    ["#ffdbb7", "#fff5d7", "#ed9c75", "#b95443", "#6f3448"],
    ["#3a4679", "#ffe2a8", "#7277b1", "#48447d", "#1c2348"],
  ][index]!;
  return (
    <svg aria-hidden="true" data-design={design} width="56" height="69" viewBox="0 0 56 69">
      {design === "cloth" ? (
        <>
          <rect width="56" height="69" fill={["#524d7c", "#7c3646", "#34547c"][index]} />
          <path
            d="M9 4H52V62H9Z"
            stroke="#ffdeaa"
            strokeOpacity=".62"
            strokeWidth=".65"
            fill="none"
          />
          <path d="M15 14H46V30H15Z" fill="#f7ebd5" />
          <path d="M20 20H41M22 24H39" stroke="#7a5a4b" strokeWidth="1.4" />
          <path
            d="m30.5 42 1.6 4.4 4.4 1.6-4.4 1.6-1.6 4.4-1.6-4.4-4.4-1.6 4.4-1.6Z"
            fill="#ffcd88"
          />
        </>
      ) : design === "horizon" ? (
        <>
          <rect width="56" height="69" fill={horizon[0]} />
          <circle cx={index === 1 ? 22 : 37} cy="22" r="10" fill={horizon[1]} />
          <path d="M0 28Q15 19 34 35L56 26V69H0Z" fill={horizon[2]} />
          <path d="M0 49Q18 30 38 34T56 30V69H0Z" fill={horizon[3]} />
          <path d="M0 42Q20 41 32 49T56 52V69H0Z" fill={horizon[4]} />
          <path
            d="m18 14 3 1.5 3-2m-12 5 2 1 2-1"
            stroke={horizon[4]}
            fill="none"
            strokeLinecap="round"
          />
        </>
      ) : index === 0 ? (
        <>
          <rect width="56" height="69" fill="#2f5181" />
          <g stroke="#cfdfed" fill="none" strokeWidth=".9">
            {Array.from({ length: 9 }, (_, i) => (
              <rect
                key={i}
                x="14"
                y="13"
                width="33"
                height="33"
                rx="2"
                transform={`rotate(${8 * i} 30 30)`}
              />
            ))}
          </g>
          <circle cx="30" cy="30" r="5" fill="#ecb760" />
        </>
      ) : index === 1 ? (
        <>
          <rect width="56" height="69" fill="#ae4c32" />
          <path fill="#efae79" d="M4 5h15v60H4z" />
          <path d="M19 65V36a18 18 0 0 1 36 0v29" fill="#f4cc96" />
          <path d="M29 65V38a13 13 0 0 1 26 0v27" fill="#b34e30" />
          <circle cx="32" cy="11" r="5" fill="#ffe6bb" />
        </>
      ) : (
        <>
          <rect width="56" height="69" fill="#ecc675" />
          <circle cx="30" cy="26" r="15" fill="#cf5828" />
          <path fill="#fcde9f" d="M0 21 18 40 35 30 56 19V69H0Z" />
          <path fill="#727a63" d="M0 31 20 40 56 26V69H0Z" />
          <path fill="#2e4446" d="M0 36 28 45 56 36V69H0Z" />
          <path fill="#f0cd83" d="M4 61 41 42 25 55 56 44V61Z" />
        </>
      )}
      <path d="M4 0v69" stroke="#000" strokeOpacity=".19" strokeWidth="2" />
      <path d="M6 0v69" stroke="#fff" strokeOpacity=".24" />
      <path d="M3 66h53" stroke="#fff9ec" strokeWidth="2" />
    </svg>
  );
}

export function NotebookShelf({
  files,
  activePath,
  coverStyle,
  label,
  onOpen,
}: {
  files: readonly RememberedFile[];
  activePath?: string;
  coverStyle?: CoverStyle;
  label: string;
  onOpen: (path: string) => void;
}) {
  const notes = files.filter((file) => /\.(md|markdown)$/iu.test(file.name)).slice(0, 3);
  if (!notes.length) return null;
  // Keep a note's cover when the same three notes change recency order.
  const order = notes.map((file) => file.path).sort();
  const ambiguous = ambiguousNoteNames(notes.map((file) => file.name));
  const parents = parentCaptions(notes);
  return (
    <section className="notebook-shelf" aria-label={label}>
      <div>{label}</div>
      {notes.map(({ name, path }) => (
        <button
          type="button"
          key={path}
          title={path}
          aria-current={path === activePath ? "page" : undefined}
          onClick={() => onOpen(path)}
        >
          <BookCover index={order.indexOf(path)} design={coverStyle} />
          <span>
            <NoteName name={name} ambiguous={ambiguous} />
          </span>
          {notes.some((file) => file.name === name && file.path !== path) && (
            <small>{parents.get(path)}</small>
          )}
        </button>
      ))}
    </section>
  );
}
