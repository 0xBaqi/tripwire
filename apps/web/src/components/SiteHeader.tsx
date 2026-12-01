import Link from "next/link";
import { CLUSTER } from "@/lib/cluster";
import { Logo } from "./Logo";

export function SiteHeader({ children }: { children?: React.ReactNode }) {
  return (
    <header className="top wrap">
      <div className="brandrow">
        <Link href="/" className="brand">
          <Logo size={30} /> Tripwire
        </Link>
        {CLUSTER.name === "devnet" && <span className="badge">devnet · test money</span>}
        <nav className="nav">
          <Link href="/">Cover</Link>
          <Link href="/stats">Stats</Link>
          <Link href="/evidence">Evidence</Link>
        </nav>
      </div>
      {children}
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="foot wrap">
      <span>
        Markets on{" "}
        <a href="https://predict-pm-amm.dev" target="_blank" rel="noreferrer">
          PREDICT's pm-AMM
        </a>{" "}
        · prices from Pyth · built on Solana
      </span>
      <a href="https://github.com/0xBaqi/tripwire" target="_blank" rel="noreferrer">
        GitHub ↗
      </a>
    </footer>
  );
}
