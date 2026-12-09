import type { Metadata } from "next";
import "./globals.css";
import { THEME_SCRIPT } from "@/shared/theme-script";
import { appUrl } from "@/server/config";

const DESCRIPTION = "Margin researches suppliers, compares proposals, negotiates within the limits you set and watches every contract, with a person approving every commitment.";

export const metadata: Metadata = {
  metadataBase: new URL(appUrl()),
  title: { default: "Margin: procurement with people in control", template: "%s — Margin" },
  description: DESCRIPTION,
  applicationName: "Margin",
  openGraph: { type: "website", siteName: "Margin", title: "Margin: procurement with people in control", description: DESCRIPTION, url: "/" },
  twitter: { card: "summary", title: "Margin: procurement with people in control", description: DESCRIPTION },
  // Signed-in pages set their own titles; nothing under /app is meant to be indexed (see robots.ts).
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
