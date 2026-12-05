// Path's own icon: the pebble (design/path-icon/round-4/2-pebble.png), cut out
// of its background and served from public/path-avatar.png.
export function PathAvatar({ className }: { className?: string }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/path-avatar.png" alt="" aria-hidden className={className} />;
}
