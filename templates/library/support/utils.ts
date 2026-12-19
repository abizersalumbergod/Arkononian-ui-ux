// Minimal class-name helper that the library components import as "@/lib/utils".
// Original code for this package (MIT, same licence as the package). Needs: npm install clsx tailwind-merge
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
