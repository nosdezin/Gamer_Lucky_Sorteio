"use client";

import { useEffect, useState } from "react";

const DISMISSED_KEY = "gamer-lucky-development-notice-dismissed";

export function DevelopmentNotice() {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    setVisible(sessionStorage.getItem(DISMISSED_KEY) !== "true");
  }, []);

  if (!visible) return null;

  return (
    <aside className="development-notice" role="status" aria-live="polite">
      <p>Este site está em desenvolvimento e ele não foi usado ainda.</p>
      <button
        type="button"
        aria-label="Fechar aviso de desenvolvimento"
        onClick={() => {
          sessionStorage.setItem(DISMISSED_KEY, "true");
          setVisible(false);
        }}
      >
        ×
      </button>
    </aside>
  );
}
