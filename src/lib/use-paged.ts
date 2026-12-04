import { useEffect, useRef, useState } from "react";

export function usePaged<T>(items: T[], pageSize: number, focusIndex = -1, resetKey = "") {
  const [page, setPage] = useState(1);
  const lastReset = useRef(resetKey);
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const current = Math.min(page, pageCount);

  useEffect(() => {
    if (lastReset.current !== resetKey) {
      lastReset.current = resetKey;
      setPage(focusIndex >= 0 ? Math.floor(focusIndex / pageSize) + 1 : 1);
      return;
    }
    if (focusIndex >= 0) setPage(Math.floor(focusIndex / pageSize) + 1);
  }, [focusIndex, pageSize, resetKey]);

  return {
    page: current,
    pageCount,
    setPage,
    visible: items.slice((current - 1) * pageSize, current * pageSize),
  };
}
