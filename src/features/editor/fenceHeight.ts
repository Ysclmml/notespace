// Keep the reservation on the generated <pre>, never as an inherited
// custom property on thousands of fences. WebKit retains substantial style
// data across repeated mounts of long documents with those properties.
const heights = new WeakMap<HTMLElement, string>();

export function syncFenceHeight(block: HTMLElement) {
  const pre = block.firstElementChild;
  if (!(
    pre instanceof HTMLElement && pre.classList.contains("milkdown-code-block-placeholder")
  ))
    return;
  const height = heights.get(block);
  if (height) pre.style.height = height;
}

export function reserveFenceHeight(block: HTMLElement, height: string) {
  heights.set(block, height);
  syncFenceHeight(block);
}

export function clearFenceHeight(block: HTMLElement) {
  if (!heights.delete(block)) return;
  const pre = block.firstElementChild;
  if (
    pre instanceof HTMLElement &&
    pre.classList.contains("milkdown-code-block-placeholder")
  )
    pre.style.removeProperty("height");
}
