/**
 * ProtoFlota BrandMark — official isometric P emblem (public/logo-protoflota.png).
 */
export function BrandMark({
  size = 28,
  className = '',
}: {
  size?: number;
  className?: string;
}) {
  return (
    <img
      src="/logo-protoflota.png"
      alt="ProtoFlota"
      width={size}
      height={size}
      style={{ width: size, height: size }}
      className={`shrink-0 object-contain select-none ${className}`}
    />
  );
}
