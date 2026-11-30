"use client";

import { useState } from "react";

export function EntryHistoryNumbers({ numbers }: { numbers: { label: string; paid: boolean }[] }) {
  const [expanded, setExpanded] = useState(false);
  const visible = numbers.slice(0, 10);
  const remaining = numbers.slice(10);

  return (
    <div className={`entry-history-numbers${expanded ? " expanded" : ""}`} aria-label="Números comprados">
      {visible.map((number) => (
        <span className={number.paid ? "status-paid" : "status-pending"} key={number.label}>{number.label}</span>
      ))}
      {remaining.length > 0 && (
        <>
          <button
            type="button"
            aria-expanded={expanded}
            aria-label={expanded ? "Mostrar menos números" : `Mostrar mais ${remaining.length} números`}
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? "Mostrar menos" : `… (+${remaining.length})`}
          </button>
          {remaining.map((number) => (
            <span className={`entry-history-extra ${number.paid ? "status-paid" : "status-pending"}`} aria-hidden={!expanded} key={number.label}>
              {number.label}
            </span>
          ))}
        </>
      )}
    </div>
  );
}
