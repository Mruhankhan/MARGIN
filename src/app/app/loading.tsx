export default function Loading() {
  return (
    <div aria-busy="true" aria-live="polite">
      <div className="skeleton" style={{ width: 260, height: 30, marginBottom: 10 }} />
      <div className="skeleton" style={{ width: 420, height: 14, marginBottom: 28 }} />
      <div className="skeleton" style={{ height: 88, marginBottom: 16 }} />
      <div className="skeleton" style={{ height: 320 }} />
      <span className="sr-only">Loading</span>
    </div>
  );
}
