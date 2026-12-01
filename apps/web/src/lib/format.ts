// Formatters shared by server and client components.
export const seconds = (value?: number) =>
  value === undefined ? "N/A" : `${value.toFixed(1)}s`;

export const usd = (value?: number) =>
  value === undefined
    ? "N/A"
    : `$${value.toFixed(value < 0.01 && value > 0 ? 4 : 3)}`;

export const count = (value?: number) =>
  value === undefined
    ? "N/A"
    : new Intl.NumberFormat("en", { notation: "compact" }).format(value);

export const date = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

export const percent = (rate?: number) =>
  rate === undefined ? "N/A" : `${(rate * 100).toFixed(1)}%`;
