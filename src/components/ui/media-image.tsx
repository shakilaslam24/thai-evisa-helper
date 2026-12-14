import Image from "next/image";
import { DestinationArt } from "./destination-art";

type MediaLike =
  | {
      url: string;
      altText?: string | null;
      width?: number | null;
      height?: number | null;
    }
  | null
  | undefined;

type Props = {
  media: MediaLike;
  /** Used for the alt text when the media record has none, and as panel label. */
  alt: string;
  className?: string;
  sizes: string;
  priority?: boolean;
  /** Varies the fallback artwork when there is no country. */
  seed?: number;
  /** ISO code or country name — picks the fallback artwork's motif. */
  country?: string | null;
  fallbackLabel?: string;
};

/**
 * Renders a CMS image, or the destination artwork when none is set. Always
 * `fill`, so the caller owns the aspect ratio and there is no layout shift
 * while the image decodes.
 *
 * Pass `country` wherever one is known: it is what stops a row of destination
 * cards rendering the same drawing four times.
 */
export function MediaImage({
  media,
  alt,
  className = "",
  sizes,
  priority = false,
  seed = 0,
  country,
  fallbackLabel,
}: Props) {
  if (!media?.url) {
    return (
      <DestinationArt seed={seed} country={country} label={fallbackLabel} className={className} />
    );
  }

  return (
    <Image
      src={media.url}
      alt={media.altText?.trim() || alt}
      fill
      sizes={sizes}
      priority={priority}
      loading={priority ? undefined : "lazy"}
      className={`object-cover ${className}`}
    />
  );
}
