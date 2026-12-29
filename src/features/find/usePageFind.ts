import { useCallback, useEffect, useRef, useState } from "react";

import type { PageFindTarget, ReplaceResult, FindMatch, FindPreview } from "./pageFind";

type Scope = FindMatch & { version: object };
function search(
  target: PageFindTarget,
  query: string,
  options: Parameters<PageFindTarget["matches"]>[1],
  scope: Scope | null,
) {
  if (scope && target.version?.() !== scope.version) return [];
  const matches = target.matches(query, options);
  return scope ? matches.filter((m) => m.from >= scope.from && m.to <= scope.to) : matches;
}

/** Keep only ephemeral editor-local state. Discard stale ranges on revision changes. */
export function usePageFind(request = 0, onRequestConsumed?: (request: number) => void) {
  const targetRef = useRef<PageFindTarget | null>(null);
  const [open, setOpen] = useState(false);
  const [focusRequest, setFocusRequest] = useState(0);
  const [options, setOptions] = useState({
    caseSensitive: false,
    wholeWord: false,
    skipCode: false,
  });
  const [scope, setScope] = useState<Scope | null>(null);
  const [canSkipCode, setCanSkipCode] = useState(false);
  const [scopeError, setScopeError] = useState(false);
  const [preview, setPreview] = useState<{
    version: object;
    rows: FindPreview[];
    count: number;
  } | null>(null);
  const clearScope = () => {
    setPreview(null);
    setScopeError(false);
    setReplaceError(null);
    setScope(null);
    setCurrent(0);
  };
  const toggleScope = () => {
    if (scope && !scopeError) return clearScope();
    setPreview(null);
    setReplaceError(null);
    const target = targetRef.current;
    const selected = target?.selection?.(),
      version = target?.version?.();
    if (!version || !selected || selected.from === selected.to) {
      setScopeError(true);
      return;
    }
    setScopeError(false);
    setScope({ from: selected.from, to: selected.to, version });
    setCurrent(0);
  };
  const [query, setQuery] = useState("");
  const [replaceOpen, setReplaceOpen] = useState(false);
  const [replacement, setReplacement] = useState("");
  const [replaceError, setReplaceError] = useState<ReplaceResult | null>(null);
  const [canReplace, setCanReplace] = useState(false);
  const [current, setCurrent] = useState(0);
  const [total, setTotal] = useState(0);
  const [navigation, setNavigation] = useState(0);
  const [revision, setRevision] = useState(0);
  const toggleOption = (name: keyof typeof options) => {
    setPreview(null);
    setOptions((last) => ({ ...last, [name]: !last[name] }));
    setCurrent(0);
    setNavigation((n) => n + 1);
    setReplaceError(null);
  };
  const openRef = useRef(open);
  const highlightedRef = useRef(false);
  const refresh = useCallback(() => {
    if (openRef.current) setRevision((value) => value + 1);
  }, []);
  const lastRequestRef = useRef(0);
  const consumeRef = useRef(onRequestConsumed);
  const lastRevealRef = useRef({ query, navigation });

  useEffect(() => {
    consumeRef.current = onRequestConsumed;
  }, [onRequestConsumed]);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => {
    if (request <= 0) {
      lastRequestRef.current = 0;
      return;
    }
    if (request === lastRequestRef.current) return;
    lastRequestRef.current = request;
    setOpen(true);
    setFocusRequest((value) => value + 1);
    consumeRef.current?.(request);
  }, [request]);

  useEffect(() => {
    const target = targetRef.current;
    if (!target) return;
    setCanReplace(Boolean(target.replace));
    setCanSkipCode(Boolean(target.canSkipCode));
    if (!open && !highlightedRef.current) return;
    const matches =
      open && query && !scopeError ? search(target, query, options, scope) : [];
    if (scope && scope.version !== target.version?.()) {
      setScopeError(true);
      setPreview(null);
    }
    const index = matches.length ? Math.min(current, matches.length - 1) : 0;
    // Reopening a remembered query or focusing the field never navigates.
    // Leave both editors untouched for an empty search with no marks to clear.
    const previous = lastRevealRef.current;
    const reveal = open && (query !== previous.query || navigation !== previous.navigation);
    lastRevealRef.current = { query, navigation };
    if (matches.length || highlightedRef.current) target.highlight(matches, index, reveal);
    highlightedRef.current = matches.length > 0;
    setTotal(matches.length);
    if (index !== current) setCurrent(index);
  }, [current, navigation, open, query, revision, options, scope, scopeError]);

  const close = useCallback(() => {
    setReplaceOpen(false);
    setScope(null);
    setScopeError(false);
    setPreview(null);
    setReplaceError(null);
    setOpen(false);
    targetRef.current?.focus();
  }, []);
  const changeQuery = useCallback((value: string) => {
    setPreview(null);
    setQuery(value);
    setCurrent(0);
    setReplaceError(null);
  }, []);
  const changeReplacement = useCallback((value: string) => {
    setPreview(null);
    setReplacement(value);
    setReplaceError(null);
  }, []);
  const togglePreview = () => {
    if (scopeError) return;
    if (preview) {
      setPreview(null);
      setReplaceError(null);
      return;
    }
    const target = targetRef.current;
    const version = target?.version?.();
    if (!version || !target?.preview || !target.replace) return;
    const matches = search(target, query, options, scope);
    setPreview({
      version,
      rows: matches.slice(0, 6).map(target.preview),
      count: matches.length,
    });
  };
  const replace = useCallback(
    (all: boolean) => {
      const target = targetRef.current;
      // An unsuccessful range request must not fall back to a document-wide
      // action, including Enter and Shift+Enter in the replacement field.
      if (!target?.replace || !query || scopeError) return;
      if (preview && target.version?.() !== preview.version) {
        setReplaceError("stale");
        return;
      }
      const matches = search(target, query, options, scope);
      const index = Math.min(current, matches.length - 1);
      const active = matches[index];
      if (!active) return;
      const result = target.replace(all ? matches : [active], replacement);
      setReplaceError(result === "replaced" ? null : result);
      if (result !== "replaced") return;
      setPreview(null);
      // Never widen a selected-range replacement to the rest of the document.
      let nextScope = scope;
      if (scope) {
        const changes = all ? matches : [active];
        const delta = changes.reduce(
          (sum, m) => sum + replacement.length - (m.to - m.from),
          0,
        );
        nextScope = { from: scope.from, to: scope.to + delta, version: target.version!() };
        setScope(nextScope);
      }
      const nextMatches = search(target, query, options, nextScope);
      const nextIndex = all
        ? 0
        : nextMatches.findIndex((match) => match.from >= active.from + replacement.length);
      setCurrent(Math.max(0, nextIndex));
      if (!all) setNavigation((value) => value + 1);
      setRevision((value) => value + 1);
    },
    [current, query, replacement, options, scope, scopeError, preview],
  );
  const move = useCallback(
    (direction: number) => {
      if (total) {
        setCurrent((value) => (value + direction + total) % total);
        setNavigation((value) => value + 1);
      }
    },
    [total],
  );

  return {
    targetRef,
    refresh,
    open,
    query,
    current,
    total,
    request: focusRequest,
    close,
    options,
    toggleOption,
    changeQuery,
    canReplace,
    replaceOpen,
    toggleReplace: () => {
      setPreview(null);
      setReplaceOpen((value) => !value);
    },
    scope,
    scopeError,
    toggleScope,
    clearScope,
    canSkipCode,
    preview,
    togglePreview,
    replacement,
    changeReplacement,
    replace,
    replaceError,
    move,
  };
}
