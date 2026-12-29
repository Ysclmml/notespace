import { linkRewriter, type RenameTarget } from "./renameLinks";

let rewrite: ReturnType<typeof linkRewriter>;
self.onmessage = ({
  data,
}: {
  data: RenameTarget | { path: string; root: string; text: string };
}) => {
  if ("from" in data) {
    rewrite = linkRewriter(data);
    return;
  }
  try {
    self.postMessage(rewrite(data.path, data.root, data.text));
  } catch {
    self.postMessage(null);
  }
};
