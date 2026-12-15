import { useEffect, useState } from "react";

/** A screen wide enough to read texts side by side: a computer, not a phone. */
export const WIDE_QUERY = "(min-width: 1024px)";

export function useWide(media = WIDE_QUERY): boolean {
  const [wide, setWide] = useState(() => typeof window !== "undefined" && window.matchMedia?.(media).matches === true);
  useEffect(() => {
    const query = window.matchMedia?.(media);
    if (!query) return;
    const update = () => setWide(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [media]);
  return wide;
}
