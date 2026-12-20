import { useIntlayer } from "react-intlayer";

import type { RailStep } from "./rail";
import type { ImportSource } from "./store";

export type ImportStep = "review" | "done" | "undone";

/** The rail's steps for the CSV/PDF wizard; the undo result keeps the final step current under its own name. */
export function useImportSteps(source: ImportSource, current: ImportStep): RailStep[] {
    const { steps } = useIntlayer("dashboard-import");
    const { steps: reviewSteps } = useIntlayer("dashboard-import-review");
    const list: { key: string; label: string }[] =
        source === "pdf"
            ? [
                  { label: steps.upload.value, key: "upload" },
                  { label: reviewSteps.categories.value, key: "categories" },
                  { label: steps.review.value, key: "review" },
                  {
                      label: steps.done.value,
                      key: "done",
                  },
              ]
            : [
                  { label: steps.upload.value, key: "upload" },
                  { label: steps.match.value, key: "match" },
                  { label: reviewSteps.categories.value, key: "categories" },
                  { label: steps.review.value, key: "review" },
                  {
                      label: steps.done.value,
                      key: "done",
                  },
              ];
    if (current === "undone") {
        const last = list.at(-1);
        if (last) {
            last.label = reviewSteps.undone.value;
        }
    }
    const active = current === "review" ? "review" : "done";
    const at = list.findIndex((step) => step.key === active);
    return list.map((step, index) => {
        let state: RailStep["state"] = "upcoming";
        if (index < at) {
            state = "done";
        } else if (index === at) {
            state = "current";
        }
        return { label: step.label, state };
    });
}
