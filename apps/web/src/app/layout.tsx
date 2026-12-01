import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "@/components/Providers";

export const metadata: Metadata = {
  metadataBase: new URL("https://tripwire.baronal.xyz"),
  // Share images come from app/opengraph-image.tsx (live odds card).
  openGraph: { title: "Tripwire", description: "Liquidation cover for Solana perps." },
  twitter: { card: "summary_large_image" },
  title: "Tripwire · liquidation cover for Solana perps",
  description: "Set a tripwire at your liquidation price. If SOL touches it before expiry, your cover pays out. Built on PREDICT's pm-AMM, settled by Pyth.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
