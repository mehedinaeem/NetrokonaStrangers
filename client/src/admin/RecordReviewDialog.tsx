import { useEffect, useId, useRef, type ReactNode } from 'react';

export function RecordReviewDialog({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={dialog}
      className="staff-review-dialog"
      aria-labelledby={heading}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <header className="staff-review-header">
        <h2 id={heading}>{title}</h2>
        <button onClick={onClose}>Close review</button>
      </header>
      <div className="staff-review-body">{children}</div>
    </dialog>
  );
}
