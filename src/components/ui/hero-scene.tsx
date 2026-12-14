/**
 * The homepage hero visual.
 *
 * Not a destination — the homepage is about all of them — so this is the house
 * scene: the same dusk horizon vocabulary as the destination cards, widened,
 * with layered ridges receding into haze and the logo's flight arc climbing
 * out of them. A gold aircraft sits at the head of the arc, which is the one
 * place on the page the mark and the landscape meet.
 *
 * It replaces an abstract panel that read as an empty navy rectangle beside
 * the headline. Inline SVG: no request, no layout shift, sharp at any size.
 */
export function HeroScene({ className = "" }: { className?: string }) {
  return (
    <div className={`absolute inset-0 overflow-hidden bg-navy-950 ${className}`}>
      <svg
        viewBox="0 0 520 620"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 h-full w-full"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <linearGradient id="hs-sky" x1="0" y1="0" x2="0.2" y2="1">
            <stop offset="0%" stopColor="#0a1530" />
            <stop offset="48%" stopColor="#142139" />
            <stop offset="100%" stopColor="#2b3f66" />
          </linearGradient>
          <radialGradient id="hs-glow" cx="0.62" cy="0.70" r="0.58">
            <stop offset="0%" stopColor="#c19864" stopOpacity="0.52" />
            <stop offset="55%" stopColor="#c19864" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#c19864" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="hs-arc" x1="0" y1="1" x2="1" y2="0">
            <stop offset="0%" stopColor="#c19864" stopOpacity="0" />
            <stop offset="45%" stopColor="#c19864" stopOpacity="0.85" />
            <stop offset="100%" stopColor="#e5ca9b" stopOpacity="0.95" />
          </linearGradient>
        </defs>

        <rect width="520" height="620" fill="url(#hs-sky)" />
        <rect width="520" height="620" fill="url(#hs-glow)" />

        {/* A sparse star field, densest at the top where the sky is deepest */}
        <g fill="#ffffff">
          {[
            [48, 64, 0.5],
            [132, 38, 0.35],
            [206, 92, 0.45],
            [288, 46, 0.3],
            [356, 110, 0.4],
            [432, 58, 0.5],
            [486, 132, 0.3],
            [84, 148, 0.3],
            [248, 168, 0.25],
            [398, 196, 0.3],
            [152, 212, 0.22],
            [462, 248, 0.25],
          ].map(([cx, cy, o]) => (
            <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.3" opacity={o} />
          ))}
        </g>

        <circle cx="322" cy="432" r="26" fill="#e5ca9b" opacity="0.9" />

        {/* Three ridges, each darker and nearer than the last */}
        <path
          d="M0 452 L62 416 L108 440 L168 396 L228 436 L286 404 L348 442 L408 410 L466 444 L520 420 L520 620 L0 620 Z"
          fill="#1c2e50"
          opacity="0.9"
        />
        <path
          d="M0 500 L74 462 L140 494 L212 456 L286 496 L360 460 L436 498 L520 466 L520 620 L0 620 Z"
          fill="#162643"
        />
        <path
          d="M0 556 L96 520 L186 552 L280 514 L378 552 L470 522 L520 544 L520 620 L0 620 Z"
          fill="#0a1530"
        />

        {/* The logo's flight path, climbing out of the ridgeline */}
        <path
          d="M-40 560 C 120 520, 260 400, 470 150"
          fill="none"
          stroke="url(#hs-arc)"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <path
          d="M-40 598 C 150 566, 300 452, 520 214"
          fill="none"
          stroke="#ffffff"
          strokeOpacity="0.14"
          strokeWidth="1"
        />
        <g transform="translate(470 150) rotate(-44)" fill="#e5ca9b">
          <path d="M0 0 -19 6.4 -19 2.4 -6 -1.8 -19 -5.8 -19 -9.8 0 -3.4 Z" />
        </g>
      </svg>
    </div>
  );
}
