import { initials, statusColor } from "./api";

export function Avatar({
  name,
  color,
  size = 40,
  status,
  showStatus = false,
}: {
  name: string;
  color: string;
  size?: number;
  status?: string;
  showStatus?: boolean;
}) {
  const fontSize = Math.max(11, Math.round(size * 0.38));
  return (
    <span
      className="relative inline-flex shrink-0 items-center justify-center rounded-full font-semibold text-white select-none"
      style={{
        width: size,
        height: size,
        backgroundColor: color || "#5865F2",
        fontSize,
        lineHeight: 1,
      }}
      aria-hidden="true"
    >
      {initials(name)}
      {showStatus ? (
        <span
          className="absolute right-0 bottom-0 rounded-full border-[3px]"
          style={{
            width: Math.max(12, size * 0.34),
            height: Math.max(12, size * 0.34),
            backgroundColor: statusColor(status),
            borderColor: "#2b2d31",
          }}
        />
      ) : null}
    </span>
  );
}
