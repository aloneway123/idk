import type { Metadata, Viewport } from "next";
import "./globals.css";
import { Nav } from "@/components/nav";
import { Footer } from "@/components/footer";
import { SessionProvider } from "@/components/session";
import { currentUser } from "@/lib/auth";

export const metadata: Metadata = {
  title: {
    default: "TokenForge - post creative AI work, pay in tokens",
    template: "%s | TokenForge",
  },
  description:
    "TokenForge is a token-metered marketplace for creative AI work. Post briefs for video prompts, scenes, product workflows and ideas. Providers deliver using their own connected Claude, ChatGPT, Gemini or OpenRouter accounts and cash out in real money.",
  keywords: ["AI marketplace", "prompt engineering", "tokens", "escrow", "creative work", "Claude", "ChatGPT"],
  openGraph: {
    title: "TokenForge",
    description: "Post creative work. Pay in tokens. Deliver with any AI.",
    type: "website",
  },
};

export const viewport: Viewport = {
  themeColor: "#05050b",
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">
        <SessionProvider initialUser={user}>
          <Nav />
          <main className="mx-auto w-full max-w-7xl px-4 pb-10 pt-8 sm:px-6">{children}</main>
          <Footer />
        </SessionProvider>
      </body>
    </html>
  );
}