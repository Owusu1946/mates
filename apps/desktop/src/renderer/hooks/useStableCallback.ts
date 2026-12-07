import { useInsertionEffect, useRef, useState } from "react";

export function useStableCallback<Args extends ReadonlyArray<unknown>, Result>(fn: (...args: Args) => Result): (...args: Args) => Result {
  const latest = useRef(fn);
  // Insertion effects run before every layout effect, so a child's layout effect already calls this render's fn.
  useInsertionEffect(() => {
    latest.current = fn;
  });
  const [stable] = useState(() => (...args: Args) => latest.current(...args));
  return stable;
}
