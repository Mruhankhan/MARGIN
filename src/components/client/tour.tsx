"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Icon } from "@/components/ui";
import { saveTutorialAction } from "@/app/app/actions/tutorials";
import { GUIDE_IDS, TUTORIALS, guideForPath, type ExampleKind, type TutorialId, type TutorialProgress, type TutorialStatus } from "@/shared/tutorials";

/* ------------------------------------------------------------------ State */

type ProgressMap = Partial<Record<TutorialId, TutorialProgress>>;

interface TourApi {
  progress: ProgressMap;
  activeId: TutorialId | null;
  start: (id: TutorialId, fromStep?: number) => void;
}

const TourContext = createContext<TourApi | null>(null);

export function useTour(): TourApi {
  const v = useContext(TourContext);
  if (!v) throw new Error("useTour must be used inside TourProvider");
  return v;
}

interface Running {
  id: TutorialId;
  index: number;
  /** +1 when moving forward, -1 back: optional steps that aren't on screen are skipped in this direction. */
  dir: 1 | -1;
}

/**
 * Runs Margin's guided tutorials. It starts the full tour on a member's first visit,
 * remembers where they stopped (per member, on the server), and lets them restart,
 * continue or take one guide at a time.
 */
export function TourProvider({ initialProgress, children }: { initialProgress: ProgressMap; children: ReactNode }) {
  const [progress, setProgress] = useState<ProgressMap>(initialProgress);
  const [run, setRun] = useState<Running | null>(null);
  const autoStarted = useRef(false);
  const pathname = usePathname();

  const save = useCallback((id: TutorialId, status: TutorialStatus, step: number) => {
    setProgress((p) => ({ ...p, [id]: { status, step } }));
    // Progress is a convenience: if saving fails, the tour still works and the next visit asks again.
    saveTutorialAction(id, status, step).catch(() => undefined);
  }, []);

  const start = useCallback(
    (id: TutorialId, fromStep = 0) => {
      const last = TUTORIALS[id].steps.length - 1;
      const index = Math.max(0, Math.min(fromStep, last));
      setRun({ id, index, dir: 1 });
      save(id, "in_progress", index);
    },
    [save],
  );

  // First visit: open the full tour. Skipping or finishing it is remembered, so it doesn't come back.
  // A tour left open (the tab was closed mid-way) picks up again, but only where it won't move you off the page you opened.
  useEffect(() => {
    if (autoStarted.current || run || !pathname.startsWith("/app")) return;
    const saved = progress.tour;
    let from: number | null = null;
    if (!saved) from = 0;
    else if (saved.status === "in_progress") {
      const route = TUTORIALS.tour.steps[saved.step]?.route;
      if (!route || route === pathname) from = saved.step;
    }
    autoStarted.current = true;
    if (from == null) return;
    const at = from;
    const t = window.setTimeout(() => start("tour", at), 700);
    return () => window.clearTimeout(t);
  }, [pathname, progress.tour, run, start]);

  const api = useMemo<TourApi>(() => ({ progress, activeId: run?.id ?? null, start }), [progress, run, start]);

  return (
    <TourContext.Provider value={api}>
      {children}
      {run ? <TourOverlay key={run.id} run={run} setRun={setRun} save={save} /> : null}
    </TourContext.Provider>
  );
}

/* ------------------------------------------------------------------ Geometry */

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const HOLE_PAD = 8;
const GAP = 14;
const EDGE = 12;
const MOBILE = 640;

function sameBox(a: Box | null, b: Box | null) {
  if (!a || !b) return a === b;
  return Math.abs(a.x - b.x) < 0.5 && Math.abs(a.y - b.y) < 0.5 && Math.abs(a.w - b.w) < 0.5 && Math.abs(a.h - b.h) < 0.5;
}

function findTarget(name: string): HTMLElement | null {
  const els = Array.from(document.querySelectorAll<HTMLElement>(`[data-tour="${CSS.escape(name)}"]`));
  return (
    els.find((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.right > 0 && r.left < window.innerWidth && getComputedStyle(el).visibility !== "hidden";
    }) ?? null
  );
}

/** The spotlight: the element plus padding, clipped to the screen. A very tall element shows its top part. */
function holeFor(el: HTMLElement): Box {
  const r = el.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const maxH = Math.max(160, vh * (vw < MOBILE ? 0.42 : 0.5));
  const x = Math.max(EDGE / 2, r.left - HOLE_PAD);
  const y = Math.max(EDGE / 2, r.top - HOLE_PAD);
  const right = Math.min(vw - EDGE / 2, r.right + HOLE_PAD);
  const bottom = Math.min(vh - EDGE / 2, r.bottom + HOLE_PAD, y + maxH);
  return { x, y, w: Math.max(0, right - x), h: Math.max(0, bottom - y) };
}

type Side = "bottom" | "top" | "right" | "left" | "center" | "sheet-bottom" | "sheet-top";

interface Placement {
  side: Side;
  x: number;
  y: number;
  arrow: number;
}

function overlaps(a: Box, b: Box) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/**
 * A wide panel leaves no room beside it, so the spotlight keeps the panel's top part
 * and the card sits below it instead of covering it.
 */
function fitHole(hole: Box, card: { w: number; h: number }): Box {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  // Phones: keep a short window on the element; the card takes the rest of the screen and scrolls if it must.
  if (vw < MOBILE) return { ...hole, h: Math.min(hole.h, Math.max(96, vh * 0.3)) };
  const room = Math.max(hole.x, vw - hole.x - hole.w);
  if (vw >= MOBILE && room >= card.w + GAP + EDGE) return hole;
  const bottomLimit = vh - EDGE - card.h - GAP;
  if (hole.y + hole.h <= bottomLimit) return hole;
  if (vw >= MOBILE && hole.y - GAP - card.h >= EDGE) return hole;
  if (vw < MOBILE && vh - hole.y - hole.h >= 0 && hole.y >= card.h + GAP + EDGE) return hole;
  return { ...hole, h: Math.max(96, bottomLimit - hole.y) };
}

/** Where the card goes: beside the spotlight, never over it, always on screen. */
function place(hole: Box | null, card: { w: number; h: number }): Placement {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const clampX = (x: number) => Math.min(Math.max(EDGE, x), vw - card.w - EDGE);
  const clampY = (y: number) => Math.min(Math.max(EDGE, y), vh - card.h - EDGE);
  if (!hole) return { side: "center", x: Math.max(EDGE, (vw - card.w) / 2), y: Math.max(EDGE, (vh - card.h) / 2), arrow: 0 };
  if (vw < MOBILE) {
    const below = hole.y + hole.h / 2 < vh / 2;
    return { side: below ? "sheet-bottom" : "sheet-top", x: EDGE, y: below ? vh - card.h - EDGE : EDGE, arrow: 0 };
  }
  const cx = hole.x + hole.w / 2;
  const cy = hole.y + hole.h / 2;
  const options: Placement[] = [
    { side: "bottom", x: clampX(cx - card.w / 2), y: hole.y + hole.h + GAP, arrow: 0 },
    { side: "right", x: hole.x + hole.w + GAP, y: clampY(cy - card.h / 2), arrow: 0 },
    { side: "top", x: clampX(cx - card.w / 2), y: hole.y - GAP - card.h, arrow: 0 },
    { side: "left", x: hole.x - GAP - card.w, y: clampY(cy - card.h / 2), arrow: 0 },
  ];
  const fits = (p: Placement) => p.x >= EDGE - 0.5 && p.y >= EDGE - 0.5 && p.x + card.w <= vw - EDGE + 0.5 && p.y + card.h <= vh - EDGE + 0.5 && !overlaps({ x: p.x, y: p.y, w: card.w, h: card.h }, hole);
  const pick = options.find(fits) ?? { side: "bottom" as Side, x: vw - card.w - EDGE * 2, y: vh - card.h - EDGE * 2, arrow: 0 };
  // The arrow points at the middle of the spotlight, along the card's edge.
  const along = pick.side === "bottom" || pick.side === "top" ? cx - pick.x : cy - pick.y;
  const span = pick.side === "bottom" || pick.side === "top" ? card.w : card.h;
  return { ...pick, arrow: Math.min(Math.max(along, 22), span - 22) };
}

/* ------------------------------------------------------------------ Overlay */

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function TourOverlay({ run, setRun, save }: { run: Running; setRun: (r: Running | null) => void; save: (id: TutorialId, status: TutorialStatus, step: number) => void }) {
  const tutorial = TUTORIALS[run.id];
  const step = tutorial.steps[run.index];
  const total = tutorial.steps.length;
  const last = run.index === total - 1;
  const router = useRouter();
  const pathname = usePathname();

  const [target, setTarget] = useState<HTMLElement | null>(null);
  const [located, setLocated] = useState(false);
  const [hole, setHole] = useState<Box | null>(null);
  const [cardSize, setCardSize] = useState({ w: 380, h: 260 });
  const [, setTick] = useState(0);
  const cardRef = useRef<HTMLDivElement>(null);
  const arrivedRef = useRef(false);
  const wasShown = useRef(false);
  const lastShown = useRef<Box | null>(null);

  const go = useCallback(
    (to: number, dir: 1 | -1) => {
      if (to < 0) return;
      if (to >= total) {
        save(run.id, "completed", 0);
        setRun(null);
        return;
      }
      arrivedRef.current = false;
      setRun({ id: run.id, index: to, dir });
      save(run.id, "in_progress", to);
    },
    [run.id, total, save, setRun],
  );

  const stop = useCallback(() => {
    save(run.id, "skipped", run.index);
    setRun(null);
    // Give focus back somewhere sensible: the Help menu, where the tour can be resumed.
    window.setTimeout(() => document.querySelector<HTMLElement>('[data-tour="help"]')?.focus(), 0);
  }, [run.id, run.index, save, setRun]);

  // Get to the step's page, then find its element.
  useEffect(() => {
    setLocated(false);
    setTarget(null);
    if (step.route && pathname !== step.route) {
      router.push(step.route);
      return;
    }
    arrivedRef.current = true;
    if (!step.target) {
      setLocated(true);
      return;
    }
    let cancelled = false;
    const began = Date.now();
    const look = () => {
      if (cancelled) return;
      const el = findTarget(step.target!);
      if (el) {
        const r = el.getBoundingClientRect();
        const topbar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--topbar-h")) || 56;
        const inView = r.top >= topbar && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth;
        if (!inView) el.scrollIntoView({ block: r.height > window.innerHeight * 0.5 || window.innerWidth < MOBILE ? "start" : "center", behavior: prefersReducedMotion() ? "auto" : "smooth" });
        setTarget(el);
        setLocated(true);
        return;
      }
      if (Date.now() - began > 2500) {
        if (step.optional) {
          go(run.index + run.dir, run.dir);
          return;
        }
        setLocated(true); // Not on screen: explain it in a centred card instead.
        return;
      }
      window.setTimeout(look, 120);
    };
    look();
    return () => {
      cancelled = true;
    };
    // pathname is in the list so arriving on the page runs the search.
  }, [run.index, run.dir, step, pathname, router, go]);

  // The person navigated away on their own (the browser's back button): pause and remember the step.
  useEffect(() => {
    if (arrivedRef.current && step.route && pathname !== step.route) stop();
  }, [pathname, step.route, stop]);

  // Follow the element as the page scrolls, resizes or re-renders.
  useEffect(() => {
    if (!target) {
      // While the next element is being found, the spotlight stays put so it can glide to it.
      if (located) setHole(null);
      return;
    }
    let raf = 0;
    let prev: Box | null = null;
    const frame = () => {
      const next = target.isConnected ? holeFor(target) : null;
      if (!sameBox(prev, next)) {
        prev = next;
        setHole(next);
      }
      raf = requestAnimationFrame(frame);
    };
    frame();
    const onResize = () => setTick((t) => t + 1);
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
    };
  }, [target, located]);

  // Measure the card so it can be placed precisely.
  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const measure = () => setCardSize((s) => (Math.abs(s.w - el.offsetWidth) > 0.5 || Math.abs(s.h - el.offsetHeight) > 0.5 ? { w: el.offsetWidth, h: el.offsetHeight } : s));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [run.index, located]);

  // Steps that finish with a real click: listen for the click on the spotlighted control.
  useEffect(() => {
    if (!target || !step.clickToAdvance) return;
    const onClick = (e: MouseEvent) => {
      if (target.contains(e.target as Node)) go(run.index + 1, 1);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [target, step.clickToAdvance, run.index, go]);

  // Keyboard: arrows move, Escape pauses, and Tab stays inside the card (plus the spotlighted control
  // when the step asks for a click), so nobody tabs into the page hidden under the veil.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Tab") {
        const card = cardRef.current;
        if (!card) return;
        const inCard = Array.from(card.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'));
        const extra = step.clickToAdvance && target ? Array.from(target.matches("a,button") ? [target] : target.querySelectorAll<HTMLElement>("a[href], button:not([disabled])")) : [];
        const stops = [...extra, ...inCard];
        if (!stops.length) return;
        const i = stops.indexOf(document.activeElement as HTMLElement);
        e.preventDefault();
        stops[(i + (e.shiftKey ? -1 : 1) + stops.length) % stops.length].focus();
        return;
      }
      if (e.key === "Escape") {
        // Another dialog (Ask Margin) handles its own Escape first.
        if (e.defaultPrevented || document.querySelector(".dialog[role='dialog']")) return;
        e.preventDefault();
        stop();
      } else if (e.key === "ArrowRight" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement)) {
        go(run.index + 1, 1);
      } else if (e.key === "ArrowLeft" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement)) {
        go(run.index - 1, -1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [run.index, go, stop, step.clickToAdvance, target]);

  useEffect(() => {
    wasShown.current = showHole;
  });

  // Move focus to the card when a step is ready, so screen readers read it and keys work.
  useEffect(() => {
    if (located) cardRef.current?.focus({ preventScroll: true });
  }, [located, run.index]);

  const vw = typeof window === "undefined" ? 0 : window.innerWidth;
  const vh = typeof window === "undefined" ? 0 : window.innerHeight;
  const rawShow = hole != null && hole.w > 0 && hole.h > 0 && (!located || target != null);
  const shown = rawShow && hole ? fitHole(hole, cardSize) : null;
  const showHole = shown != null;
  const placement = place(shown, cardSize);
  // The first spotlight fades in where it belongs (no flight from the corner); a closing one fades where it was.
  const fresh = showHole && !wasShown.current;
  if (shown) lastShown.current = shown;
  const drawn = shown ?? lastShown.current;
  // The card never grows past the space beside the spotlight; its text scrolls and the buttons stay put.
  const roomFor = (): number => {
    if (!shown || vw >= MOBILE) return vh - EDGE * 2;
    if (placement.side === "sheet-bottom" || placement.side === "bottom") return vh - (shown.y + shown.h) - GAP - EDGE;
    if (placement.side === "sheet-top" || placement.side === "top") return shown.y - GAP - EDGE;
    return vh - EDGE * 2;
  };
  const maxCard = Math.max(200, roomFor());
  const interactive = Boolean(step.clickToAdvance && located && target && showHole);

  const part = tutorial.parts.find((p) => run.index >= p.start && run.index < p.start + p.length) ?? tutorial.parts[0];
  const partIndex = tutorial.parts.indexOf(part);
  const welcome = run.id === "tour" && run.index === 0;

  return (
    <div className="tour" data-ready={located ? "true" : undefined}>
      {showHole && shown ? (
        <>
          {/* Four invisible panes stop clicks around the spotlight; the spotlight itself stays usable when a step asks for a click. */}
          <div className="tour-block" style={{ left: 0, top: 0, width: vw, height: shown.y }} />
          <div className="tour-block" style={{ left: 0, top: shown.y + shown.h, width: vw, height: Math.max(0, vh - shown.y - shown.h) }} />
          <div className="tour-block" style={{ left: 0, top: shown.y, width: shown.x, height: shown.h }} />
          <div className="tour-block" style={{ left: shown.x + shown.w, top: shown.y, width: Math.max(0, vw - shown.x - shown.w), height: shown.h }} />
          {!interactive ? <div className="tour-block" style={{ left: shown.x, top: shown.y, width: shown.w, height: shown.h }} /> : null}
        </>
      ) : (
        <div className="tour-scrim" />
      )}
      <div
        className="tour-hole"
        data-on={showHole ? "true" : undefined}
        data-fresh={fresh ? "true" : undefined}
        data-interactive={interactive ? "true" : undefined}
        style={drawn ? { transform: `translate3d(${drawn.x}px, ${drawn.y}px, 0)`, width: drawn.w, height: drawn.h } : undefined}
        aria-hidden="true"
      />
      <div
        ref={cardRef}
        className="tour-card"
        role="dialog"
        aria-modal="false"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        tabIndex={-1}
        data-side={placement.side}
        style={{ transform: `translate3d(${placement.x}px, ${placement.y}px, 0)`, maxHeight: maxCard, ["--arrow" as string]: `${placement.arrow}px` }}
      >
        <div className="tour-head">
          <div className="tour-part">
            <span className="tour-part-label">{welcome ? "Welcome" : run.id === "tour" ? `Part ${partIndex + 1} of ${tutorial.parts.length}, ${part.label}` : `${tutorial.title} guide`}</span>
            <Segments run={run} />
          </div>
          <button type="button" className="tour-x" onClick={stop} aria-label="Close the tutorial. You can continue it from Help.">
            <Icon name="x" size={14} />
          </button>
        </div>
        <div className="tour-content" aria-live="polite">
          <h2 className="tour-title" id="tour-title">
            {step.title}
          </h2>
          <p className="tour-body" id="tour-body">
            {step.body}
          </p>
          {step.example ? <Example kind={step.example} /> : null}
          {step.why ? (
            <p className="tour-why">
              <strong>Why it matters.</strong> {step.why}
            </p>
          ) : null}
          {step.action ? (
            <p className="tour-action" data-click={interactive ? "true" : undefined}>
              <Icon name={interactive ? "arrow" : "info"} size={14} />
              <span>{step.action}</span>
            </p>
          ) : null}
          {located && step.target && !showHole ? <p className="tour-note">This part of the page isn&apos;t on screen for your role or screen size, so it&apos;s described here.</p> : null}
        </div>
        <div className="tour-foot">
          {welcome ? (
            <>
              <button type="button" className="btn btn-ghost btn-sm" onClick={stop}>
                Not now
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => go(1, 1)}>
                Start the tour
              </button>
            </>
          ) : (
            <>
              <span className="tour-count">
                Step {run.index + 1} of {total}
              </span>
              <button type="button" className="btn btn-ghost btn-sm tour-skip" onClick={stop}>
                Skip tutorial
              </button>
              <button type="button" className="btn btn-sm" onClick={() => go(run.index - 1, -1)} disabled={run.index === 0}>
                Back
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => go(run.index + 1, 1)}>
                {last ? "Finish" : "Next"}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/** Progress: one segment per part of the tour (or per step of a guide), filled as you go. */
function Segments({ run }: { run: Running }) {
  const t = TUTORIALS[run.id];
  const segs =
    run.id === "tour"
      ? t.parts.map((p) => (run.index === 0 ? 0 : Math.min(1, Math.max(0, (run.index - p.start + 1) / p.length))))
      : t.steps.map((_, i) => (i <= run.index ? 1 : 0));
  return (
    <span className="tour-segs" aria-hidden="true">
      {segs.map((f, i) => (
        <span key={i} className="tour-seg">
          <span style={{ transform: `scaleX(${f})` }} />
        </span>
      ))}
    </span>
  );
}

/* ------------------------------------------------------------------ Examples (labelled; never your data) */

function Example({ kind }: { kind: ExampleKind }) {
  return (
    <figure className="tour-ex" data-kind={kind}>
      <figcaption>Example, not your data</figcaption>
      {kind === "corridor" ? (
        <div className="tour-corridor">
          <div className="tour-corridor-track">
            <span className="tour-corridor-band" />
            <span className="tour-corridor-pin" data-at="target" />
            <span className="tour-corridor-pin" data-at="max" />
            <span className="tour-corridor-pin" data-at="offer" />
          </div>
          <div className="tour-corridor-legend">
            <span>
              Target <b>$4.40</b>
            </span>
            <span>
              Maximum <b>$4.65</b>
            </span>
            <span data-tone="bad">
              Supplier offer <b>$4.85</b>
            </span>
          </div>
          <p>The offer is above the maximum, so Margin counters at $4.45 and won&apos;t accept on its own.</p>
        </div>
      ) : kind === "clause" ? (
        <div className="tour-clause">
          <div className="tour-clause-ref">Clause 7, Term and renewal</div>
          <p>The agreement renews automatically for successive 12-month terms unless either party gives notice 60 days before the end date.</p>
          <div className="row wrap">
            <span className="badge" data-tone="warn">
              Automatic renewal
            </span>
            <span className="badge" data-tone="info">
              Notice by Oct 2
            </span>
          </div>
        </div>
      ) : kind === "routing" ? (
        <div className="tour-route">
          <div className="tour-route-head">
            Request for <b>$84,000</b>, above the $25,000 threshold
          </div>
          <ul>
            <li>
              <span>Buyer, approves up to $50,000</span>
              <span className="badge" data-tone="neutral">
                Can&apos;t approve
              </span>
            </li>
            <li>
              <span>Finance approver, up to $250,000</span>
              <span className="badge" data-tone="good">
                Routed here
              </span>
            </li>
          </ul>
        </div>
      ) : (
        <ol className="tour-flow">
          {["Request", "Suppliers", "Negotiation", "Approval", "Contract"].map((s, i) => (
            <li key={s}>
              {i > 0 ? <Icon name="chevron" size={12} /> : null}
              <span>{s}</span>
            </li>
          ))}
        </ol>
      )}
    </figure>
  );
}

/* ------------------------------------------------------------------ Help menu and Learn page */

function statusText(p: TutorialProgress | undefined, steps: number) {
  if (!p) return "Not started";
  if (p.status === "completed") return "Completed";
  if (p.step > 0) return `Stopped at step ${p.step + 1} of ${steps}`;
  return "Not started";
}

function resumable(p: TutorialProgress | undefined) {
  return p != null && p.status !== "completed" && p.step > 0;
}

/** Top-bar Help: the guide for this page, continue or restart the tour, and the Learn page. */
export function HelpMenu() {
  const { progress, start } = useTour();
  const pathname = usePathname();
  const ref = useRef<HTMLDetailsElement>(null);
  const guide = guideForPath(pathname);
  const close = () => ref.current?.removeAttribute("open");
  const pick = (id: TutorialId, from = 0) => {
    close();
    start(id, from);
  };
  const tour = progress.tour;

  return (
    <details className="help-menu" ref={ref}>
      <summary className="btn btn-ghost btn-sm help-chip" data-tour="help" aria-label="Help and tutorials">
        <Icon name="help" size={16} />
        <span className="hide-sm">Help</span>
      </summary>
      <div className="panel help-pop">
        <div className="help-pop-body">
          {guide ? (
            <button type="button" className="help-item" onClick={() => pick(guide)}>
              <Icon name="play" size={14} />
              <span>
                <strong>Guide to {TUTORIALS[guide].title}</strong>
                <span className="help-item-sub">{TUTORIALS[guide].summary}</span>
              </span>
            </button>
          ) : null}
          {resumable(tour) ? (
            <button type="button" className="help-item" onClick={() => pick("tour", tour!.step)}>
              <Icon name="arrow" size={14} />
              <span>
                <strong>Continue the tour</strong>
                <span className="help-item-sub">From step {tour!.step + 1} of {TUTORIALS.tour.steps.length}</span>
              </span>
            </button>
          ) : null}
          <button type="button" className="help-item" onClick={() => pick("tour", 0)}>
            <Icon name="rotate" size={14} />
            <span>
              <strong>{tour ? "Restart the tour" : "Take the tour"}</strong>
              <span className="help-item-sub">{TUTORIALS.tour.summary}</span>
            </span>
          </button>
          <Link href="/app/learn" className="help-item" onClick={close}>
            <Icon name="book" size={14} />
            <span>
              <strong>Learn Margin</strong>
              <span className="help-item-sub">Every guide and your progress</span>
            </span>
          </Link>
        </div>
      </div>
    </details>
  );
}

/** The Learn page's list: the tour and each guide, with progress and the right action. */
export function LearnList() {
  const { progress, start } = useTour();
  const items: TutorialId[] = ["tour", ...GUIDE_IDS];
  return (
    <ul className="learn-list">
      {items.map((id) => {
        const t = TUTORIALS[id];
        const p = progress[id];
        const done = p?.status === "completed";
        return (
          <li key={id} className="learn-item" data-main={id === "tour" ? "true" : undefined}>
            <div className="learn-item-text">
              <div className="learn-item-title">
                {id === "tour" ? t.title : `Guide to ${t.title}`}
                <span className="badge" data-tone={done ? "good" : resumable(p) ? "copper" : "neutral"}>
                  {statusText(p, t.steps.length)}
                </span>
              </div>
              <p>{t.summary}</p>
              <span className="learn-item-meta">
                {t.steps.length} steps, about {Math.max(1, Math.round(t.steps.length * 0.2))} {t.steps.length * 0.2 >= 1.5 ? "minutes" : "minute"}
              </span>
            </div>
            <div className="learn-item-actions">
              {resumable(p) ? (
                <>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => start(id, p!.step)}>
                    Continue
                  </button>
                  <button type="button" className="btn btn-sm" onClick={() => start(id, 0)}>
                    Start over
                  </button>
                </>
              ) : (
                <button type="button" className={`btn btn-sm${!p && id === "tour" ? " btn-primary" : ""}`} onClick={() => start(id, 0)}>
                  {done ? "Replay" : "Start"}
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
