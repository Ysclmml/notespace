import { ChoiceMenu } from "../../app/shell/ChoiceMenu";
import { defaultCover, type WorkspaceAppearance } from "../workspace/workspaceHistory";
import { WorkspaceBadge } from "../workspace/WorkspaceStyle";
import type { WorkspaceSearchRoot } from "./types";

export function WorkspaceScopePicker({
  allLabel,
  appearanceFor,
  captions,
  disabled,
  label,
  onChange,
  value,
  workspaces,
}: {
  readonly allLabel: string;
  readonly appearanceFor?: (path: string) => WorkspaceAppearance;
  readonly captions: ReadonlyMap<string, string>;
  readonly disabled: boolean;
  readonly label: string;
  readonly onChange: (path: string) => void;
  readonly value: string;
  readonly workspaces: readonly WorkspaceSearchRoot[];
}) {
  const options = [
    {
      value: "",
      label: `${allLabel} (${workspaces.length})`,
      icon: (
        <svg
          aria-hidden="true"
          width="17"
          height="17"
          viewBox="0 0 20 20"
          stroke="currentColor"
          strokeWidth="1.5"
          fill="none"
          strokeLinejoin="round"
          strokeLinecap="round"
        >
          <path d="m2 6 8-4 8 4-8 4zM2 10l8 4 8-4M2 14l8 4 8-4" />
        </svg>
      ),
    },
    ...workspaces.map(({ path }) => ({
      value: path,
      label: captions.get(path) ?? path,
      accessibleName: path,
      icon: (
        <WorkspaceBadge
          appearance={appearanceFor?.(path) ?? defaultCover(path, "orbit")}
          fallback="orbit"
        />
      ),
    })),
  ];
  const selected = options.find((o) => o.value === value) ?? options[0]!;
  return (
    <div className="workspace-search__scope-picker">
      <span className="workspace-search__control-label">{label}</span>
      <ChoiceMenu
        label={label}
        value={selected.value}
        className="workspace-scope"
        disabled={disabled}
        options={options}
        onChange={onChange}
      />
    </div>
  );
}
