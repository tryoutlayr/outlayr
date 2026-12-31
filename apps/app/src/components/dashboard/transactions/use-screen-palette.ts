import { useMirror } from "@outlayr/shared/lifecycle";

import { claimPalette } from "@/components/dashboard/shell/palette-claim";
import type { CheckedRows } from "@/components/dashboard/shell/palette-claim";

import type { FoldedRow } from "../home/rows";

interface ScreenPaletteInput {
    docked: boolean;
    onDelete: () => void;
    selected: FoldedRow | null;
    selection: CheckedRows;
}

/** Lends the app palette the entry beside the list, and the checked rows, which Mod+K then opens on. */
export function useScreenPalette({ docked, onDelete, selected, selection }: ScreenPaletteInput) {
    const { picked, scope, tags } = selection;
    useMirror([picked, tags, scope.count, scope.hasUnselectedOnPage, scope.matchCount, scope.net], () =>
        picked.length > 0 ? claimPalette("selection", selection) : undefined
    );
    useMirror([docked, onDelete, selected], () =>
        docked && selected !== null ? claimPalette("entry", { onDelete, row: selected }) : undefined
    );
}
