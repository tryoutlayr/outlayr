import type { ImportFlowEvent } from "@/domain/import-flow";
import type { ImportSourceId } from "@/domain/import-sources";
import { importDraftStore } from "@/lib/import-draft-store";

/** Readies the import sheet for a file of this kind, or picks up the draft left on one. */
export function startFileImport(sourceId: ImportSourceId): void {
    if (importDraftStore.getSnapshot().flow.sourceId !== sourceId) {
        importDraftStore.clear();
    }
    const resume = importDraftStore.getResumeStep();
    if (resume === "source") {
        importDraftStore.dispatch({ sourceId, type: "sourceSelected" });
    }
    importDraftStore.setStep(resume === "source" ? "file" : resume);
}

export function startNotionImport(event: ImportFlowEvent): void {
    importDraftStore.clear();
    importDraftStore.dispatch({ sourceId: "notion", type: "sourceSelected" });
    importDraftStore.dispatch(event);
    importDraftStore.setStep("file");
}
