"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Wordmark } from "@/components/brand";
import { Icon } from "@/components/ui";

const LINKS = [
  { href: "/#product", label: "Product" },
  { href: "/#solutions", label: "Solutions" },
  { href: "/#how-it-works", label: "How It Works" },
  { href: "/#security", label: "Security" },
  { href: "/#pricing", label: "Pricing" },
];

export function SiteNav() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const h = () => setScrolled(window.scrollY > 8);
    h();
    window.addEventListener("scroll", h, { passive: true });
    return () => window.removeEventListener("scroll", h);
  }, []);
  return (
    <header className="site-nav" data-scrolled={scrolled} data-open={open}>
      <div className="site-wrap site-nav-inner">
        <Link href="/" aria-label="Meridian home">
          <Wordmark size={22} />
        </Link>
        <nav className="site-links" aria-label="Main">
          {LINKS.map((l) => (
            <a key={l.href} href={l.href} onClick={() => setOpen(false)}>
              {l.label}
            </a>
          ))}
        </nav>
        <div className="site-nav-right">
          <Link href="/login" className="btn btn-ghost site-hide-sm">
            Sign In
          </Link>
          <Link href="/demo" className="btn btn-primary">
            Request a Demo
          </Link>
          <button type="button" className="btn btn-ghost btn-icon site-menu" aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            <Icon name={open ? "x" : "menu"} />
          </button>
        </div>
      </div>
    </header>
  );
}
