import Link from "next/link";
import { IconChevronDown } from "@/components/ui/icons";
import { resolveScene } from "@/components/ui/destination-art";

export type Crumb = { name: string; path: string };

/**
 * The shared inner-page header: a navy band with breadcrumbs and the page
 * title. Using one component everywhere is what makes the inner pages feel
 * like one site rather than seven.
 *
 * Behind the text sits the same dusk horizon the destination cards use, so a
 * country's page and its card show one place. It is masked away from the left
 * where the heading sits, and the logo's flight arc is drawn over it — the
 * band used to be flat navy with two faint lines, which read as unfinished
 * next to the artwork further down the page.
 */
export function PageHero({
  eyebrow,
  title,
  titleAccent,
  description,
  crumbs,
  country,
  seed = 0,
  children,
}: {
  eyebrow?: string;
  title: string;
  titleAccent?: string;
  description?: string;
  crumbs: Crumb[];
  /** ISO code or country name — picks the horizon behind the title. */
  country?: string | null;
  seed?: number;
  children?: React.ReactNode;
}) {
  const scene = resolveScene(country, seed);

  return (
    <section className="on-navy panel-navy relative isolate overflow-hidden">
      <div className="pointer-events-none absolute inset-0 -z-10" aria-hidden="true">
        <svg
          className="absolute inset-0 h-full w-full"
          viewBox="0 0 400 300"
          preserveAspectRatio="xMaxYMax slice"
          aria-hidden="true"
          focusable="false"
        >
          <defs>
            <radialGradient
              id={`${scene.uid}-ph-glow`}
              cx={(scene.sunX / 400).toFixed(3)}
              cy="0.72"
              r="0.55"
            >
              <stop offset="0%" stopColor="#c19864" stopOpacity="0.42" />
              <stop offset="60%" stopColor="#c19864" stopOpacity="0.08" />
              <stop offset="100%" stopColor="#c19864" stopOpacity="0" />
            </radialGradient>
            {/* Clears the left third so the heading never fights the silhouette */}
            <linearGradient id={`${scene.uid}-ph-mask`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#000" stopOpacity="0" />
              <stop offset="42%" stopColor="#000" stopOpacity="0.35" />
              <stop offset="100%" stopColor="#000" stopOpacity="1" />
            </linearGradient>
            <mask id={`${scene.uid}-ph-fade`}>
              <rect width="400" height="300" fill={`url(#${scene.uid}-ph-mask)`} />
            </mask>
          </defs>

          <rect width="400" height="300" fill={`url(#${scene.uid}-ph-glow)`} opacity="0.9" />
          <g mask={`url(#${scene.uid}-ph-fade)`}>
            <circle cx={scene.sunX} cy="198" r="15" fill="#e5ca9b" opacity="0.5" />
            <path d={scene.far} fill="#1c2e50" opacity="0.75" />
            {scene.snow ? <path d={scene.snow} fill="#9aa8c4" opacity="0.3" /> : null}
            <path d={scene.near} fill="#0a1530" opacity="0.85" />
            {scene.detail ? (
              <path
                d={scene.detail}
                fill="none"
                stroke="#0a1530"
                strokeWidth="2.4"
                strokeLinecap="round"
                opacity="0.85"
              />
            ) : null}
          </g>
        </svg>

        <svg
          className="absolute inset-0 h-full w-full opacity-[0.22]"
          viewBox="0 0 1200 340"
          preserveAspectRatio="xMidYMid slice"
          aria-hidden="true"
          focusable="false"
        >
          <path
            d="M-100 300 C 320 200, 720 140, 1300 30"
            fill="none"
            stroke="#c19864"
            strokeWidth="1.4"
          />
          <path
            d="M-100 340 C 360 250, 780 190, 1300 92"
            fill="none"
            stroke="#ffffff"
            strokeWidth="1"
            strokeOpacity="0.35"
          />
        </svg>
      </div>

      <div className="container-df pb-14 pt-8 sm:pb-16 sm:pt-10">
        <Breadcrumbs crumbs={crumbs} />

        <div className="mt-9 max-w-3xl">
          {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
          <h1 className="mt-5 text-h1 font-semibold">
            {title}
            {titleAccent ? <span className="accent"> {titleAccent}</span> : null}
          </h1>
          {description ? <p className="lead mt-5">{description}</p> : null}
          {children}
        </div>
      </div>
    </section>
  );
}

export function Breadcrumbs({ crumbs }: { crumbs: Crumb[] }) {
  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex flex-wrap items-center gap-1 text-[0.8125rem]">
        {crumbs.map((crumb, index) => {
          const isLast = index === crumbs.length - 1;
          return (
            <li key={crumb.path} className="flex items-center gap-1">
              {index > 0 ? (
                <IconChevronDown
                  width={13}
                  height={13}
                  className="-rotate-90 text-white/30"
                  aria-hidden="true"
                />
              ) : null}
              {isLast ? (
                <span
                  className="inline-flex min-h-[26px] items-center text-white/80"
                  aria-current="page"
                >
                  {crumb.name}
                </span>
              ) : (
                <Link
                  href={crumb.path}
                  className="inline-flex min-h-[26px] items-center text-white/55 underline-offset-4 transition-colors hover:text-gold-200 hover:underline"
                >
                  {crumb.name}
                </Link>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
