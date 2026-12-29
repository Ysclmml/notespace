import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { restoreDialogFocus } from "./dialogFocus";
import { CloseIcon } from "./icons";

// Keep secondary information out of the document's scroll layout. Mount
// the content only while requested, including potentially long raw headers.
export function DetailDialog({
  title,
  closeLabel,
  onClose,
  children,
  className,
}: {
  title: string;
  closeLabel: string;
  onClose: () => void;
  children: ReactNode;
  className: string;
}) {
  const id = useId();
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const previous = document.activeElement;
    const dialog = ref.current!;
    if (dialog.showModal) dialog.showModal();
    else dialog.open = true;
    return () => restoreDialogFocus(previous, { close: () => dialog.close?.() });
  }, []);
  return (
    <dialog
      ref={ref}
      className={`dialog-surface detail-dialog ${className}`}
      aria-modal="true"
      aria-labelledby={id}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="dialog-heading">
        <h2 id={id}>{title}</h2>
        <button
          type="button"
          className="dialog-close"
          aria-label={closeLabel}
          onClick={onClose}
        >
          <CloseIcon />
        </button>
      </header>
      {children}
    </dialog>
  );
}
