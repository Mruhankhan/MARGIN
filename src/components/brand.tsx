/** Margin mark: a circle cut by its meridian, with two offset bars like a price corridor. */
export function Mark({ size = 22, inverse = false }: { size?: number; inverse?: boolean }) {
  const stroke = inverse ? "var(--band-mark)" : "var(--forest)";
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="none" stroke={stroke} strokeWidth="1.8" />
      <path d="M12 2v20" stroke={stroke} strokeWidth="1.8" />
      <path d="M5 9.5h7M12 14.5h7" stroke="var(--copper)" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

/** `inverse` is for dark panels such as the sign-in side panel. */
export function Wordmark({ size = 22, inverse = false }: { size?: number; inverse?: boolean }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: "var(--s2)" }}>
      <Mark size={size} inverse={inverse} />
      <span style={{ fontFamily: "var(--font-display)", fontSize: size * 0.98, letterSpacing: "-0.01em", color: inverse ? "var(--band-ink)" : "var(--ink)" }}>Margin</span>
    </span>
  );
}
