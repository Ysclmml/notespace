import type { SVGProps } from "react";
import type { NotebookMark } from "../settings/model";

type IconProps = SVGProps<SVGSVGElement>;

function IconFrame({ children, ...props }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      height="18"
      viewBox="0 0 24 24"
      width="18"
      {...props}
    >
      {children}
    </svg>
  );
}

export function BookmarkIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <path
        d="M5 4.5A1.5 1.5 0 0 1 6.5 3h11A1.5 1.5 0 0 1 19 4.5V21l-7-4.5L5 21Z"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
    </IconFrame>
  );
}

const menuPaths = {
  copy: "M9 8h11v13H9zM15 5V3H4v13h2",
  folder: "M3 6V4h7l2 3h9v13H3V6Z",
  filter: "M3 5h18l-7 8v5l-4 2v-7Z",
  palette:
    "M12 3a9 9 0 1 0 0 18c3 0-1-5 3-5h2c6 0 5-13-5-13ZM7 12h.6M10 8h.6M15 8h.6M17 12h.6",
  quick: "M10 21H4V3h10l5 5v3M13 3v6h6m-1 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm-1 3 4 3",
  file: "M6 3h8l5 5v13H5V3h1ZM14 3v6h5M9 13h6m-6 4h4",
  workspace: "M3 7V5h7l2 2h9v12H3V7ZM9 13h6m-3-3v6",
  save: "M4 3h12l5 5v13H3V3h1Zm3 0v6h9V3M7 21v-8h10v8",
  saveAs: "M11 20H4V4h11l3 3v2m-10-5v5h6V4m-2 13 6-6 3 3-6 6-4 1 1-4Z",
  split: "M3 4h18v16H3zM12 4v16",
  history: "M3 5v5h5M3 10a9 9 0 1 1 1 7m8-10v6l4 2",
  export: "M12 3v12m-5-7 5-5 5 5M4 13v7h16v-7",
  reopen: "M8 5 3 10l5 5M3 10h12a5 5 0 0 1 0 10h-3",
  links: "M10 7l2-2a5 5 0 1 1 7 7l-2 2m-3 3-2 2a5 5 0 1 1-7-7l2-2m1 6 8-8",
  cleanup: "M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7",
  images: "M3 4h18v16H3zM6 20l9-10 6 7M10 9a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z",
  mobile: "M8 2h8q2 0 2 2v16q0 2-2 2H8q-2 0-2-2V4q0-2 2-2ZM11 18h2",
  settings:
    "M3 7h4m6 0h8M3 17h9m6 0h3M13 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm5 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  focus: "M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5",
  help: "M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM9 9a3 3 0 1 1 4 3q-1 .5-1 2m0 3v.1",
};
export function MenuIcon({ name }: { name: keyof typeof menuPaths }) {
  return (
    <IconFrame>
      <path
        d={menuPaths[name]}
        stroke="currentColor"
        strokeWidth="1.65"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </IconFrame>
  );
}

export function ArrowLeftIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <path
        d="m15 18-6-6 6-6"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.8"
      />
    </IconFrame>
  );
}

export function ArrowRightIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <path
        d="m9 18 6-6-6-6"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.8"
      />
    </IconFrame>
  );
}

export function QuickOpenIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <path
        d="M14 3H6a1.5 1.5 0 0 0-1.5 1.5v15A1.5 1.5 0 0 0 6 21h12a1.5 1.5 0 0 0 1.5-1.5v-11L14 3Zm0 0v5.5h5.5M8.5 13h7m-7 3.5h4"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.6"
      />
    </IconFrame>
  );
}

export function StarIcon(props: IconProps) {
  return (
    <IconFrame viewBox="0 0 18 18" {...props}>
      <path
        d="m9 2 2.1 4.25 4.7.7-3.4 3.3.8 4.7L9 12.75 4.8 15l.8-4.75-3.4-3.3 4.7-.7z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.3"
      />
    </IconFrame>
  );
}

export function CloseIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <path
        d="m6 6 12 12M18 6 6 18"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </IconFrame>
  );
}

export function SearchIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <circle cx="10.5" cy="10.5" r="5.75" stroke="currentColor" strokeWidth="1.7" />
      <path d="m15 15 4 4" stroke="currentColor" strokeLinecap="round" strokeWidth="1.7" />
    </IconFrame>
  );
}

export function PanelLeftIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <rect
        height="15"
        rx="2"
        stroke="currentColor"
        strokeWidth="1.6"
        width="17"
        x="3.5"
        y="4.5"
      />
      <path d="M9 5v14" stroke="currentColor" strokeWidth="1.6" />
    </IconFrame>
  );
}

export function MoreIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <circle cx="6" cy="12" fill="currentColor" r="1.25" />
      <circle cx="12" cy="12" fill="currentColor" r="1.25" />
      <circle cx="18" cy="12" fill="currentColor" r="1.25" />
    </IconFrame>
  );
}

export function PlusIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <path
        d="M12 5v14M5 12h14"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.7"
      />
    </IconFrame>
  );
}

export function FolderIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <path
        d="M3.5 7.5A2.5 2.5 0 0 1 6 5h4l2 2h6A2.5 2.5 0 0 1 20.5 9.5v7A2.5 2.5 0 0 1 18 19H6a2.5 2.5 0 0 1-2.5-2.5v-9Z"
        stroke="currentColor"
        strokeLinejoin="round"
        strokeWidth="1.6"
      />
    </IconFrame>
  );
}

export function OutlineIcon(props: IconProps) {
  return (
    <IconFrame {...props}>
      <path
        d="M6 6h12M6 12h9M6 18h6"
        stroke="currentColor"
        strokeLinecap="round"
        strokeWidth="1.7"
      />
      <circle cx="3.5" cy="6" fill="currentColor" r="1" />
      <circle cx="3.5" cy="12" fill="currentColor" r="1" />
      <circle cx="3.5" cy="18" fill="currentColor" r="1" />
    </IconFrame>
  );
}

const markColors = {
  orbit: "var(--book-cover, #6366ec)",
  mountain: "#4266a3",
  sun: "#bb572c",
  petal: "#ac4d72",
  moon: "#514681",
};

export function WorkspaceMark({
  mark = "orbit",
  cover,
  ...props
}: IconProps & { mark?: NotebookMark; cover?: string }) {
  return (
    <IconFrame {...props} data-mark={mark} strokeLinejoin="round" strokeWidth="1.25">
      <rect x="1" y="1" width="22" height="22" rx="5" fill={cover ?? markColors[mark]} />
      <path
        d="M5 20.5h14M5 4v13"
        stroke="white"
        strokeOpacity=".72"
        strokeLinecap="round"
      />
      {mark === "orbit" && (
        <g stroke="white" transform="rotate(38 13 11)">
          <ellipse cx="13" cy="11" rx="4.2" ry="7" />
          <ellipse cx="13" cy="11" rx="7" ry="4.2" />
          <circle cx="13" cy="11" r="1" fill="white" />
        </g>
      )}
      {mark === "mountain" && (
        <>
          <circle cx="16.8" cy="7.4" r="2" fill="#ffdc95" />
          <path
            d="m6 16 5-9 5 9M13.5 16l3.2-5 3.3 5"
            stroke="white"
            strokeLinecap="round"
          />
        </>
      )}
      {mark === "sun" && (
        <>
          <path d="M7.8 13a5.2 5.2 0 0 1 10.4 0" fill="#ffe8ad" />
          <path
            d="M7 13h12M9 16h8M13 4v1M6.5 7l1 1M19.5 7l-1 1"
            stroke="white"
            strokeLinecap="round"
          />
        </>
      )}
      {mark === "petal" && (
        <g fill="#ffe0e8">
          {[0, 60, 120].map((angle) => (
            <ellipse
              key={angle}
              cx="13"
              cy="11"
              rx="2.3"
              ry="6.8"
              transform={`rotate(${angle} 13 11)`}
            />
          ))}
          <circle cx="13" cy="11" r="1.8" fill="#9d3d61" />
        </g>
      )}
      {mark === "moon" && (
        <>
          <path d="M13 5A6.2 6.2 0 1 0 19 13 6 6 0 0 1 13 5" fill="#fff2ce" />
          <path d="M17 5v5m-2.5-2.5h5" stroke="white" strokeLinecap="round" />
        </>
      )}
    </IconFrame>
  );
}

const modePaths = {
  read: "M12 6.5Q7.5 3 2 5v14q5-2 10 1 5-3 10-1V5q-5.5-2-10 1.5V20",
  edit: "m5 15 11.7-11.6a2 2 0 0 1 2.9 0l1 1a2 2 0 0 1 0 2.9L9 19l-6 2 2-6ZM15 5l4 4M5 15l4 4",
  source: "m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16",
  visual: "M4 5h16M12 5v14M9 19h6M4 8V5m16 3V5",
};

export function ModeIcon({ mode }: { mode: keyof typeof modePaths }) {
  return (
    <IconFrame width="16" height="16">
      <path
        d={modePaths[mode]}
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </IconFrame>
  );
}
