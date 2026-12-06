"use client";

import { useEffect } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

/*
 * Scroll choreography for the marketing page. The page renders complete without it:
 * every rule here starts from what the server sent, and nothing runs under reduced motion.
 */
export function MarketingMotion() {
  useEffect(() => {
    gsap.registerPlugin(ScrollTrigger);
    const root = document.querySelector<HTMLElement>(".mk");
    if (!root) return;
    const mm = gsap.matchMedia();

    mm.add("(prefers-reduced-motion: no-preference)", () => {
      root.dataset.motion = "on";

      // Hero: the workspace starts tipped back and settles flat as it scrolls into reading position.
      const tilt = root.querySelector("[data-stage-tilt]");
      if (tilt) {
        gsap.fromTo(
          tilt,
          { rotateX: 16, scale: 0.94, y: 8 },
          {
            rotateX: 0,
            scale: 1,
            y: 0,
            ease: "none",
            scrollTrigger: { trigger: "[data-stage]", start: "top 85%", end: "top 25%", scrub: 0.6 },
          },
        );
      }

      // Section entrances: below the fold only, once each.
      gsap.utils.toArray<HTMLElement>("[data-reveal]").forEach((el) => {
        gsap.from(el, {
          y: 28,
          opacity: 0,
          duration: 0.8,
          ease: "power3.out",
          scrollTrigger: { trigger: el, start: "top 88%", once: true },
        });
      });

      // Sourcing: landed-cost bars grow from zero, the recommended row last.
      const bars = gsap.utils.toArray<HTMLElement>("[data-bar]");
      if (bars.length) {
        gsap.from(bars, {
          scaleX: 0,
          transformOrigin: "left center",
          duration: 1,
          ease: "power3.out",
          stagger: 0.12,
          scrollTrigger: { trigger: bars[0], start: "top 80%", once: true },
        });
      }

      // Negotiation: each step, as it reaches the middle of the screen, brings its part of the chart in.
      const neg = root.querySelector<HTMLElement>("[data-neg]");
      if (neg) {
        const show = (k: number) => {
          neg.dataset.step = String(k);
          neg.querySelectorAll<HTMLElement>("[data-at]").forEach((n) => n.classList.toggle("is-on", Number(n.dataset.at) <= k));
          neg.querySelectorAll<HTMLElement>("[data-step-item]").forEach((n) => n.classList.toggle("is-on", Number(n.dataset.stepItem) === k));
        };
        neg.dataset.live = "true";
        show(0);
        gsap.utils.toArray<HTMLElement>("[data-step-item]").forEach((el) => {
          ScrollTrigger.create({
            trigger: el,
            start: "top 60%",
            end: "bottom 60%",
            onToggle: (self) => self.isActive && show(Number(el.dataset.stepItem)),
          });
        });
      }

      // Contract: highlights sweep across the flagged clauses, then the margin notes arrive.
      const doc = root.querySelector("[data-doc]");
      if (doc) {
        const tl = gsap.timeline({ scrollTrigger: { trigger: doc, start: "top 70%", once: true } });
        tl.from(doc.querySelectorAll(".doc-hl"), { backgroundSize: "0% 100%", duration: 0.7, ease: "power2.inOut", stagger: 0.35 });
        tl.from(doc.querySelectorAll(".note"), { x: 24, opacity: 0, duration: 0.6, ease: "power3.out", stagger: 0.35 }, 0.3);
      }

      // Platform: one record travels the rail as you scroll; each station lights as it passes.
      const rail = root.querySelector<HTMLElement>("[data-rail]");
      if (rail) {
        const stations = gsap.utils.toArray<HTMLElement>("[data-station]");
        rail.style.setProperty("--progress", "0");
        ScrollTrigger.create({
          trigger: rail,
          start: "top 75%",
          end: "bottom 45%",
          scrub: true,
          onUpdate: (self) => {
            rail.style.setProperty("--progress", self.progress.toFixed(3));
            stations.forEach((s, idx) => s.classList.toggle("is-on", self.progress >= idx / (stations.length - 1) - 0.02));
          },
        });
      }

      return () => {
        rail?.style.removeProperty("--progress");
        delete root.dataset.motion;
      };
    });

    return () => mm.revert();
  }, []);

  return null;
}
