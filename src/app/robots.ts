import type { MetadataRoute } from "next";
import { appUrl } from "@/server/config";

/** Only the public pages are for search engines. The app, sign-in callbacks and invitation links are not. */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: "*", allow: ["/", "/login", "/signup"], disallow: ["/app", "/auth", "/invite", "/api", "/onboarding", "/select-organization"] }],
    sitemap: `${appUrl()}/sitemap.xml`,
  };
}
