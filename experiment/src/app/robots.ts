import type { MetadataRoute } from "next";
import { flags } from "@/lib/config";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/marketplace", "/how-it-works", "/pricing", "/security", "/u/"],
        disallow: ["/api/", "/dashboard", "/wallet", "/connections", "/settings", "/admin", "/tasks/new"],
      },
    ],
    sitemap: `${flags.appUrl}/sitemap.xml`,
  };
}