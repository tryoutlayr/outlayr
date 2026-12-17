import { createFileRoute } from "@tanstack/react-router";

import { FileImport } from "@/components/dashboard/import/file-import";
import { importSearch } from "@/components/dashboard/import/search";
import { pageHead } from "@/lib/route-title";

export const Route = createFileRoute("/_account/_app/import/file")({
    head: pageHead("import"),
    component: File,
    validateSearch: importSearch,
});

function File() {
    const { from, kind } = Route.useSearch();
    return <FileImport fromData={from === "data"} kind={kind === "pdf" ? "pdf" : "csv"} />;
}
