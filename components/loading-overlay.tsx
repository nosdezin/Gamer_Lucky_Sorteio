"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

export function LoadingOverlay({ label }: { label: string }) {
  const [host, setHost] = useState<HTMLElement | null>(null);

  useEffect(() => {
    setHost(document.body);
  }, []);

  if (!host) return null;

  return createPortal(
    <div className="account-loading" role="status" aria-live="polite">
      <span className="loading-spinner" aria-hidden="true" />
      <span>{label}</span>
    </div>,
    host,
  );
}
