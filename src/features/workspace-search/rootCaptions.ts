import { parentCaptions } from "../workspace/quickCandidates";

/** The same short, unambiguous workspace labels in filters, results and history. */
export function rootCaptions(paths: readonly string[]) {
  const entries = paths.map((path) => ({
    name: path.split(/[/\\]/u).at(-1) || path,
    path,
  }));
  const parents = parentCaptions(entries, { duplicatesOnly: true });
  return new Map(
    entries.map(({ path, name }) => {
      const parent = parents.get(path);
      return [path, parent ? parent.replace(/\/$/u, "") + "/" + name : name];
    }),
  );
}
