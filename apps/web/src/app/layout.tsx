import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Tripwire · liquidation cover for Solana perps",
  description: "Set a tripwire at your liquidation price. If SOL touches it before expiry, your cover pays out. Built on PREDICT's pm-AMM, settled by Pyth.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
