export interface ImagePreview {
  readonly kind: "image";
  readonly source: string;
  readonly title: string;
  readonly reference?: string;
  readonly documentPath?: string;
  readonly imageAlt?: string;
  readonly imageTitle?: string;
}
export type PreviewVisual =
  | (ImagePreview & {
      readonly gallery?: {
        readonly index: number;
        readonly items: readonly ImagePreview[];
      };
    })
  | {
      readonly kind: "mermaid";
      readonly source: string;
      readonly title: string;
      readonly focusX?: number;
      readonly focusY?: number;
    };
