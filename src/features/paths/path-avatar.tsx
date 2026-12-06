// Path's own icon: the pebble (design/path-icon/round-4/2-pebble.png), cut
// out of its background and served from public/path-avatar.png.
//
// Default render layers two things:
//   1. A div filled with the liquid-purple animation, masked by the PNG so
//      only the pebble silhouette shows the animated colour.
//   2. The original PNG on top with `mix-blend-mode: screen` so the white
//      eyes stay bright on top of the liquid, while the purple body blends
//      into the colour below.
// Pass `plain` to skip the liquid and render the static PNG (login page).
export function PathAvatar({
  className,
  plain = false,
}: {
  className?: string;
  plain?: boolean;
}) {
  if (plain) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src="/path-avatar.png" alt="" aria-hidden className={className} />;
  }
  return (
    <div aria-hidden className={`relative inline-block ${className ?? ""}`}>
      {/* Liquid fill clipped to the pebble silhouette. */}
      <div
        className="liquid-purple absolute inset-0"
        style={{
          WebkitMaskImage: "url(/path-avatar.png)",
          maskImage: "url(/path-avatar.png)",
          WebkitMaskSize: "contain",
          maskSize: "contain",
          WebkitMaskRepeat: "no-repeat",
          maskRepeat: "no-repeat",
          WebkitMaskPosition: "center",
          maskPosition: "center",
        }}
      />
      {/* Original mascot on top: screen blend keeps the white eyes bright
          over the moving colour; the purple body blends into the liquid. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/path-avatar.png"
        alt=""
        className="relative mix-blend-screen h-full w-full"
      />
    </div>
  );
}
