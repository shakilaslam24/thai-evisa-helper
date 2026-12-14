/**
 * Destination artwork.
 *
 * A travel site lives on photography, and this one ships with none: the brief
 * forbids invented content, and stock imagery is the administrator's licensing
 * decision, not ours. The previous stand-in was a single abstract panel, which
 * meant four destination cards in a row rendered four identical dark
 * rectangles — the thing that made the page look unfinished rather than
 * designed.
 *
 * So each destination gets its own drawing instead: a layered dusk horizon
 * with silhouettes chosen from the country, lit by one gold sun. Ten motifs
 * cover the destinations this agency sells, and anything unmapped falls back
 * to a mountain horizon varied by seed, so a new country is never blank.
 *
 * These are deliberately abstract. They evoke a place; they do not pretend to
 * photograph it. The moment an administrator uploads a real photograph it is
 * used instead — see MediaImage.
 *
 * Inline SVG: no image request, about a kilobyte, sharp at any size.
 */

/** Silhouette bands on a 400x300 stage, horizon near y=210. */
const MOTIFS: Record<string, { far: string; near: string; detail?: string; snow?: string }> = {
  mountains: {
    far: "M0 210 L40 168 L72 190 L104 150 L140 196 L176 162 L214 198 L250 158 L292 194 L330 166 L368 198 L400 176 L400 300 L0 300 Z",
    near: "M0 236 L54 206 L96 230 L146 198 L198 232 L250 204 L302 234 L356 208 L400 232 L400 300 L0 300 Z",
  },
  pagoda: {
    far: "M0 214 L36 198 L62 208 L96 186 L128 206 L164 192 L200 210 L242 190 L280 208 L320 194 L360 210 L400 198 L400 300 L0 300 Z",
    near: "M0 248 L92 248 L92 230 L104 230 L98 218 L112 218 L106 206 L118 206 L112 196 L124 196 L118 186 L130 186 L124 176 L136 176 L136 166 L140 166 L140 176 L152 176 L146 186 L158 186 L152 196 L164 196 L158 206 L170 206 L164 218 L178 218 L172 230 L184 230 L184 248 L264 248 L264 222 L276 222 L272 212 L284 212 L280 202 L292 202 L292 194 L296 194 L296 202 L308 202 L304 212 L316 212 L312 222 L324 222 L324 248 L400 248 L400 300 L0 300 Z",
  },
  fuji: {
    far: "M0 212 L60 204 L120 210 L150 196 L186 150 L200 140 L214 150 L250 196 L286 208 L340 200 L400 212 L400 300 L0 300 Z",
    near: "M0 250 L120 250 L120 240 L128 240 L128 232 L124 232 L124 226 L176 226 L176 232 L172 232 L172 240 L180 240 L180 250 L400 250 L400 300 L0 300 Z",
  },
  temple: {
    far: "M0 216 L48 206 L88 214 L132 200 L178 214 L226 202 L272 214 L318 204 L364 214 L400 206 L400 300 L0 300 Z",
    near: "M0 252 L84 252 L84 238 L92 238 L96 206 L100 166 L104 206 L108 238 L116 238 L116 252 L172 252 L172 234 L180 234 L184 198 L188 150 L192 198 L196 234 L204 234 L204 252 L262 252 L262 240 L270 240 L274 210 L278 174 L282 210 L286 240 L294 240 L294 252 L400 252 L400 300 L0 300 Z",
  },
  towers: {
    far: "M0 220 L52 212 L96 218 L148 208 L196 218 L248 210 L300 218 L352 210 L400 218 L400 300 L0 300 Z",
    near: "M0 254 L58 254 L58 232 L78 232 L78 254 L104 254 L104 214 L112 214 L112 192 L118 192 L118 160 L124 148 L130 160 L130 192 L136 192 L136 214 L144 214 L144 254 L168 254 L168 214 L176 214 L176 192 L182 192 L182 160 L188 148 L194 160 L194 192 L200 192 L200 214 L208 214 L208 254 L240 254 L240 226 L262 226 L262 254 L306 254 L306 236 L332 236 L332 254 L400 254 L400 300 L0 300 Z",
  },
  skyline: {
    far: "M0 222 L30 206 L56 220 L86 200 L116 218 L150 198 L184 216 L220 202 L256 218 L292 204 L330 218 L366 206 L400 220 L400 300 L0 300 Z",
    near: "M0 256 L24 256 L24 228 L44 228 L44 244 L62 244 L62 212 L80 212 L80 236 L98 236 L98 196 L116 196 L116 230 L134 230 L134 208 L156 208 L156 240 L174 240 L174 184 L194 184 L194 222 L214 222 L214 246 L234 246 L234 206 L254 206 L254 232 L274 232 L274 200 L294 200 L294 238 L314 238 L314 216 L336 216 L336 248 L356 248 L356 226 L378 226 L378 250 L400 250 L400 300 L0 300 Z",
  },
  islands: {
    far: "M0 220 Q30 218 54 220 Q74 196 96 220 Q130 216 158 220 Q182 190 208 220 Q244 216 276 220 Q298 200 320 220 Q360 218 400 220 L400 300 L0 300 Z",
    near: "M0 250 Q40 244 82 250 Q120 242 160 250 Q210 242 256 250 Q304 244 350 250 Q376 247 400 250 L400 300 L0 300 Z",
    detail:
      "M96 220 L96 196 M96 196 Q86 190 78 196 M96 196 Q106 189 114 195 M96 198 Q88 198 82 206 M96 198 Q104 198 110 206 M208 220 L208 192 M208 192 Q197 186 188 192 M208 192 Q219 185 228 191 M208 194 Q199 195 192 203 M208 194 Q217 195 224 203",
  },
  domes: {
    far: "M0 218 L44 210 L92 216 L140 206 L188 216 L238 206 L288 216 L338 208 L400 216 L400 300 L0 300 Z",
    near: "M0 252 L52 252 L52 222 L56 222 L56 198 L60 222 L64 222 L64 252 L96 252 Q96 212 122 212 Q148 212 148 252 L186 252 L186 220 L190 220 L190 194 L194 220 L198 220 L198 252 L236 252 Q236 218 258 218 Q280 218 280 252 L318 252 L318 224 L322 224 L322 202 L326 224 L330 224 L330 252 L400 252 L400 300 L0 300 Z",
  },
  alps: {
    far: "M0 208 L44 160 L70 182 L108 128 L146 180 L184 142 L224 188 L266 150 L310 190 L352 162 L400 196 L400 300 L0 300 Z",
    near: "M0 244 L62 206 L114 240 L168 200 L224 242 L280 208 L336 242 L400 214 L400 300 L0 300 Z",
    snow: "M62 206 L48 216 L56 217 L62 213 L70 218 L78 215 Z M168 200 L152 212 L161 213 L168 208 L177 214 L186 210 Z M280 208 L266 219 L274 220 L280 215 L288 220 L296 217 Z",
  },
  bridge: {
    far: "M0 224 L56 216 L116 224 L176 214 L236 224 L296 216 L356 224 L400 218 L400 300 L0 300 Z",
    near: "M0 262 L400 262 L400 300 L0 300 Z",
    detail:
      "M0 246 L400 246 M92 246 L92 168 M292 246 L292 168 M0 214 Q46 246 92 176 Q192 246 292 176 Q346 246 400 214 M118 246 L118 198 M144 246 L144 214 M170 246 L170 226 M196 246 L196 232 M222 246 L222 226 M248 246 L248 214 M274 246 L274 198 M84 168 L100 168 M284 168 L300 168",
  },
};

/**
 * Country code to motif. Unlisted countries fall back to a seeded horizon —
 * the agency adds destinations from the admin panel and must never have to
 * wait for a developer to draw one.
 */
const BY_COUNTRY: Record<string, string> = {
  CN: "pagoda",
  JP: "fuji",
  TH: "temple",
  MY: "towers",
  SG: "skyline",
  HK: "skyline",
  KR: "skyline",
  AE: "domes",
  SA: "domes",
  TR: "domes",
  PH: "islands",
  ID: "islands",
  MV: "islands",
  LK: "islands",
  CH: "alps",
  AT: "alps",
  NP: "alps",
  MN: "mountains",
  IN: "domes",
  US: "bridge",
  GB: "bridge",
  AU: "bridge",
  CA: "alps",
  VN: "islands",
};

/**
 * Tour packages carry a country NAME, not a code — "Japan", not "JP" — so the
 * same artwork can be reached either way. Only destinations this agency is
 * likely to sell are listed; anything else falls through to the seed.
 */
const BY_NAME: Record<string, string> = {
  china: "CN",
  japan: "JP",
  thailand: "TH",
  malaysia: "MY",
  singapore: "SG",
  "hong kong": "HK",
  "south korea": "KR",
  korea: "KR",
  indonesia: "ID",
  bali: "ID",
  maldives: "MV",
  "sri lanka": "LK",
  philippines: "PH",
  vietnam: "VN",
  nepal: "NP",
  india: "IN",
  dubai: "AE",
  uae: "AE",
  "united arab emirates": "AE",
  "saudi arabia": "SA",
  turkey: "TR",
  switzerland: "CH",
  austria: "AT",
  mongolia: "MN",
  australia: "AU",
  canada: "CA",
  "united kingdom": "GB",
  uk: "GB",
  usa: "US",
  "united states": "US",
};

/** Accepts "JP" or "Japan" and answers with a motif key, or null. */
function motifFor(country: string): string | null {
  const value = country.trim();
  if (!value) return null;
  if (value.length === 2) return BY_COUNTRY[value.toUpperCase()] ?? null;
  const code = BY_NAME[value.toLowerCase()];
  return code ? (BY_COUNTRY[code] ?? null) : null;
}

const ORDER = Object.keys(MOTIFS);

type Props = {
  /** ISO code ("JP") or country name ("Japan"). Decides the motif. */
  country?: string | null;
  /** Varies the sun, and picks the motif when the country is unknown. */
  seed?: number;
  className?: string;
  /** Short label drawn into the corner, e.g. a city name. */
  label?: string;
};

export type Scene = {
  key: string;
  far: string;
  near: string;
  detail?: string;
  snow?: string;
  /** Horizontal position of the sun on the 400-wide stage. */
  sunX: number;
  /** Stable id fragment, so two scenes on one page cannot share gradient ids. */
  uid: string;
};

/**
 * Resolves a country (or a seed) to the scene to draw. Exported because the
 * inner-page header draws the same horizon at a different scale, and the two
 * must agree: the China visa page and the China card show one place.
 */
export function resolveScene(country?: string | null, seed = 0): Scene {
  const value = (country ?? "").trim();
  const key = motifFor(value) ?? ORDER[Math.abs(seed) % ORDER.length] ?? "mountains";
  const motif = MOTIFS[key] ?? MOTIFS.mountains!;

  // Derived from the country, so a destination's artwork is identical on every
  // page it appears on; from the seed when there is no country.
  const source = value || String(seed);
  let offset = 0;
  for (let i = 0; i < source.length; i += 1) offset = (offset * 31 + source.charCodeAt(i)) % 9973;

  return { key, ...motif, sunX: 54 + (offset % 292), uid: `da-${key}-${offset}` };
}

export function DestinationArt({ country, seed = 0, className = "", label }: Props) {
  const motif = resolveScene(country, seed);
  const { sunX, uid } = motif;

  return (
    <div className={`absolute inset-0 overflow-hidden bg-navy-950 ${className}`}>
      <svg
        viewBox="0 0 400 300"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 h-full w-full"
        aria-hidden="true"
        focusable="false"
      >
        <defs>
          <linearGradient id={`${uid}-sky`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0a1530" />
            <stop offset="55%" stopColor="#162643" />
            <stop offset="100%" stopColor="#2b3f66" />
          </linearGradient>
          <radialGradient id={`${uid}-glow`} cx={(sunX / 400).toFixed(3)} cy="0.70" r="0.62">
            <stop offset="0%" stopColor="#c19864" stopOpacity="0.55" />
            <stop offset="55%" stopColor="#c19864" stopOpacity="0.12" />
            <stop offset="100%" stopColor="#c19864" stopOpacity="0" />
          </radialGradient>
        </defs>

        <rect width="400" height="300" fill={`url(#${uid}-sky)`} />
        <rect width="400" height="300" fill={`url(#${uid}-glow)`} />
        <circle cx={sunX} cy="196" r="17" fill="#e5ca9b" opacity="0.92" />

        <path d={motif.far} fill="#1c2e50" opacity="0.92" />
        {motif.snow ? <path d={motif.snow} fill="#9aa8c4" opacity="0.5" /> : null}
        <path d={motif.near} fill="#0a1530" />
        {motif.detail ? (
          <path
            d={motif.detail}
            fill="none"
            stroke="#0a1530"
            strokeWidth="2.4"
            strokeLinecap="round"
          />
        ) : null}
      </svg>

      {label ? (
        <span className="absolute bottom-4 left-4 font-display text-sm font-semibold tracking-tight text-white/80">
          {label}
        </span>
      ) : null}
    </div>
  );
}
