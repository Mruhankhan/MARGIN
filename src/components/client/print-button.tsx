"use client";

import { Icon } from "@/components/ui";

/** Opens the browser's print dialog; the page's print styles show only the document. */
export function PrintButton({ label = "Print or save as PDF" }: { label?: string }) {
  return (
    <button type="button" className="btn" onClick={() => window.print()}>
      <Icon name="file" size={14} />
      {label}
    </button>
  );
}
