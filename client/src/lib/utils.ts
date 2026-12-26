import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** A colour (hex, var(--…) or any CSS colour) at `pct`% opacity: works with the theme tokens. */
export const tint = (color: string, pct: number) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;

/** Rounds a sum of prices to cents: 3 × 5.40 + 5.80 adds up to 22.000000000000004 */
export const toCents = (n: number) => Math.round(n * 100) / 100;
