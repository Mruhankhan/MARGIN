import type { Metadata } from "next";
import "./globals.css";
import { THEME_SCRIPT } from "@/shared/theme-script";

export const metadata: Metadata = {
  title: { default: "Margin: procurement with people in control", template: "%s — Margin" },
  description: "Margin researches suppliers, compares proposals, negotiates within the limits you set and watches every contract, with a person approving every commitment.",
};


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
