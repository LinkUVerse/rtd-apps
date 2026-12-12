import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { useCursorPagination } from "./Pagination";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

it("advances the visible page only after the next cursor request succeeds", async () => {
  let resolveNext!: () => void;
  const fetchNextPage = vi.fn(() => new Promise<void>((resolve) => { resolveNext = resolve; }));
  const query = {
    data: { pages: [{ id: 1 }] },
    isFetchingNextPage: false,
    hasNextPage: true,
    fetchNextPage,
  } as any;
  const node = document.createElement("div");
  const root = createRoot(node);
  function Harness() {
    const current = useCursorPagination<{ id: number }>(query);
    return <><span>{current.data?.id ?? "none"}</span><button onClick={current.pagination.onNext}>next</button></>;
  }
  try {
    await act(async () => root.render(<Harness />));
    await act(async () => (node.querySelector("button") as HTMLButtonElement).click());
    expect(fetchNextPage).toHaveBeenCalledOnce();
    expect(node.querySelector("span")?.textContent).toBe("1");
    query.data = { pages: [{ id: 1 }, { id: 2 }] };
    query.isFetchingNextPage = false;
    await act(async () => resolveNext());
    await act(async () => root.render(<Harness />));
    expect(node.querySelector("span")?.textContent).toBe("2");
  } finally {
    await act(async () => root.unmount());
  }
});
