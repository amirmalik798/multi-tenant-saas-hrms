import { normalizeEmailText } from "@/lib/api-client";

export function EmailAddress({
  value,
  className = "",
}: {
  value?: string | null;
  className?: string;
}) {
  if (!value) return null;

  return (
    <span className={`email-address ${className}`.trim()}>
      {normalizeEmailText(value)}
    </span>
  );
}
