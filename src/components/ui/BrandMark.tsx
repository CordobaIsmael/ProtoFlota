/**
 * ProtoFlota BrandMark — preserves the original heavy-freight truck + telemetry beacon mark
 * from public/icon.svg in the proprietary "Acero Nocturno & Baliza Ámbar" identity.
 */
export function BrandMark({
  size = 28,
  className = '',
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 128 128"
      width={size}
      height={size}
      aria-label="ProtoFlota"
      className={`shrink-0 ${className}`}
    >
      <rect width="128" height="128" rx="18" fill="#17212B" />
      <rect
        x="4"
        y="4"
        width="120"
        height="120"
        rx="15"
        fill="none"
        stroke="#2B3B4B"
        strokeWidth="3"
      />
      {/* Semirremolque / Caja de carga */}
      <path d="M20 46h56v34H20z" fill="#EDF1F5" />
      {/* Cabina Tractor */}
      <path d="M76 55h21l11 14v11H76z" fill="#9EB0C0" />
      {/* Ejes */}
      <circle cx="38" cy="86" r="10" fill="#FAFBFC" stroke="#0E151B" strokeWidth="4" />
      <circle cx="91" cy="86" r="10" fill="#FAFBFC" stroke="#0E151B" strokeWidth="4" />
      {/* Baliza de Telemetría Ámbar */}
      <rect x="88" y="22" width="20" height="20" rx="3" fill="#E69422" />
    </svg>
  );
}
