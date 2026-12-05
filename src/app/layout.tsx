import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Meridian — AI commercial operations", template: "%s — Meridian" },
  description: "Meridian researches suppliers, compares proposals, negotiates within the limits you set and watches every contract, with a person approving every commitment.",
};

// Applies the saved theme before paint to avoid a flash.
const THEME_SCRIPT = `try{var t=localStorage.getItem("meridian-theme");if(t==="dark"||t==="light")document.documentElement.dataset.theme=t;}catch(e){}`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
