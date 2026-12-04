// Pre-sized AVIF and WebP files in public/art, so pictures need no image server at runtime.
type ArtProps = {
  name: "hero" | "how-it-works" | "problem" | "check";
  widths: readonly number[];
  ratio: readonly [number, number];
  sizes: string;
  alt: string;
  className?: string;
  priority?: boolean;
};

export function Art({ name, widths, ratio, sizes, alt, className, priority }: ArtProps) {
  const set = (ext: string) => widths.map((w) => `/art/${name}-${w}.${ext} ${w}w`).join(", ");
  const fallback = widths[0] ?? 1200;
  return (
    <picture className={className}>
      <source type="image/avif" srcSet={set("avif")} sizes={sizes} />
      <source type="image/webp" srcSet={set("webp")} sizes={sizes} />
      <img
        src={`/art/${name}-${fallback}.webp`}
        width={ratio[0]}
        height={ratio[1]}
        alt={alt}
        sizes={sizes}
        loading={priority ? "eager" : "lazy"}
        fetchPriority={priority ? "high" : "auto"}
        decoding="async"
      />
    </picture>
  );
}
