"use client";

import { useEffect, useRef } from "react";

export function PracticeLeaveDialog({
  onSaveExit,
  onEnd,
  onCancel,
}: {
  onSaveExit: () => void;
  onEnd: () => void;
  onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  return (
    <div
      className="leave-dialog-wrap"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <div
        className="leave-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="leave-dialog-title"
        aria-describedby="leave-dialog-detail"
      >
        <h2 id="leave-dialog-title">Leave the table?</h2>
        <p id="leave-dialog-detail">
          Save keeps this Practice game so you can come back. End game starts a fresh session.
        </p>
        <div className="leave-dialog-act">
          <button type="button" className="leave-save" onClick={onSaveExit}>
            Save &amp; exit to Home
          </button>
          <button type="button" className="leave-end" onClick={onEnd}>
            End game
          </button>
          <button ref={cancelRef} type="button" className="leave-cancel" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
