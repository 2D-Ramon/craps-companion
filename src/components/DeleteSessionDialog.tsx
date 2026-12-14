"use client";

import { useEffect, useRef } from "react";

export function DeleteSessionDialog({
  summary,
  onCancel,
  onConfirm,
}: {
  summary: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    try {
      if (!el.open) el.showModal();
    } catch {
      el.setAttribute("open", "");
    }
    cancelRef.current?.focus();
    return () => {
      if (el.open) el.close();
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      className="session-dialog"
      aria-labelledby="delete-session-title"
      aria-describedby="delete-session-detail"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      onClick={(event) => {
        const node = dialogRef.current;
        if (!node) return;
        const rect = node.getBoundingClientRect();
        const inside =
          event.clientX >= rect.left &&
          event.clientX <= rect.right &&
          event.clientY >= rect.top &&
          event.clientY <= rect.bottom;
        if (!inside) onCancel();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Tab") return;
        const root = dialogRef.current;
        if (!root) return;
        const focusable = [...root.querySelectorAll<HTMLElement>("button, [href], input, select, textarea")].filter(
          (el) => !el.hasAttribute("disabled") && el.tabIndex !== -1,
        );
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        if (!(active instanceof HTMLElement) || !root.contains(active)) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
          return;
        }
        if (event.shiftKey && active === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          event.preventDefault();
          first.focus();
        }
      }}
    >
      <h2
        id="delete-session-title"
        className="font-[family-name:var(--font-display)] text-xl text-gold leading-tight"
      >
        Delete this session?
      </h2>
      <p id="delete-session-detail" className="mt-2 text-sm leading-snug">
        {summary}
      </p>
      <p className="mt-2 text-xs text-muted">This removes it from this device.</p>
      <div className="mt-4 flex gap-2">
        <button ref={cancelRef} type="button" className="pit-btn flex-1" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="pit-btn-danger flex-1" onClick={onConfirm}>
          Delete
        </button>
      </div>
    </dialog>
  );
}
