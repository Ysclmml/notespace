import { HighlightStyle } from "@codemirror/language";
import { tags } from "@lezer/highlight";

// The same token should read identically in a fence, a text tab and a preview.
export const codeHighlightStyle = HighlightStyle.define([
  { tag: tags.comment, color: "var(--code-comment, var(--ink-500))", fontStyle: "italic" },
  {
    tag: [tags.keyword, tags.modifier, tags.operatorKeyword],
    color: "var(--code-keyword)",
  },
  { tag: [tags.string, tags.special(tags.string)], color: "var(--code-string)" },
  { tag: [tags.number, tags.bool, tags.null], color: "var(--code-number)" },
  { tag: [tags.typeName, tags.className, tags.namespace], color: "var(--code-type)" },
  { tag: [tags.function(tags.variableName), tags.labelName], color: "var(--accent-600)" },
  { tag: [tags.propertyName, tags.attributeName], color: "var(--code-property)" },
  { tag: [tags.variableName, tags.name], color: "var(--ink-800)" },
  {
    tag: [tags.punctuation, tags.bracket],
    color: "var(--code-punctuation, var(--ink-500))",
  },
]);
