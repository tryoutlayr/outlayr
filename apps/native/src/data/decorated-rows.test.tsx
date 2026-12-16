// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { expect, test } from "vite-plus/test";

import { migratedDatabase } from "@/db/test-database";

import { useDecoratedRows } from "./transactions";

const row = (id: string) => ({ categoryId: null, id });

// Built during render, `growing` loses its held page and every row re-renders on each page grow. The compiler
// check still sees a cached call, so only this catches it.
test("keeps decorated rows through a page grow", async () => {
    const db = migratedDatabase({ foreignKeys: false });
    const page = [row("a"), row("b")];
    const { result, rerender } = await renderHook(({ rows }) => useDecoratedRows(db, rows), {
        initialProps: { rows: page },
    });
    const first = result.current;
    await rerender({ rows: [...page, row("c")] });

    expect(result.current.map((decorated) => decorated.id)).toStrictEqual(["a", "b", "c"]);
    expect(result.current[0]).toBe(first[0]);
    expect(result.current[1]).toBe(first[1]);
});
