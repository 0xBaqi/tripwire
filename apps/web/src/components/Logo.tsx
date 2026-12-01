/** Tripwire mark: a candle whose wick touches the tripwire. */
export function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="100 100 600 600" aria-hidden>
      <path d="M400 165V480" stroke="#f2f3f5" strokeWidth="26" strokeLinecap="round" />
      <path d="M400 480V540" stroke="#f6d9c4" strokeWidth="26" />
      <rect x="326" y="216" width="148" height="208" rx="24" fill="#f2f3f5" />
      <circle cx="400" cy="544" r="64" fill="#ff7f1f" opacity=".28" />
      <path d="M150 544H650" stroke="#ff7f1f" strokeWidth="30" strokeLinecap="round" />
      <circle cx="400" cy="544" r="34" fill="#ff7f1f" />
    </svg>
  );
}

/** The thumbnail's price line dipping onto a dashed barrier, as a hero backdrop. */
export function TripLine() {
  const pts = "0,62 60,58 120,64 180,54 240,59 300,50 360,55 420,45 480,51 540,42 600,47 660,40 720,46 780,44 840,52 890,49 925,57 952,96 978,61 1030,55 1080,58 1140,50 1200,54 1260,48 1320,51";
  return (
    <svg className="tripline" viewBox="0 0 1320 120" preserveAspectRatio="none" aria-hidden>
      <polyline points={pts} fill="none" stroke="#d6d8dc" strokeWidth="2.2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
      <line x1="0" y1="96" x2="1320" y2="96" stroke="#ff7f1f" strokeWidth="2" strokeDasharray="10 8" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
