import Delete02Icon from "@hugeicons-pro/core-stroke-rounded/Delete02Icon";
import Search01Icon from "@hugeicons-pro/core-stroke-rounded/Search01Icon";

import { SheetHeader, SheetHeaderIconButton } from "@/components/sheet-header";

import type { TransactionFormCtaProps } from "./cta";

/**
 * A sheet (edit) has no app bar, so its actions go in the `SheetHeader` it draws first: render this before the form's
 * scroller so that header lands on top. Save stays on the stage's own button, a tap away once the keyboard closes.
 */
export function TransactionFormCta({
    deleteBlocked = false,
    deleteLabel,
    lookupBusy,
    lookupLabel,
    onDelete,
    onLookup,
    sheet,
}: TransactionFormCtaProps) {
    return sheet === undefined ? null : (
        <SheetHeader title={sheet.title}>
            {onLookup ? (
                <SheetHeaderIconButton
                    accessibilityLabel={lookupLabel ?? ""}
                    disabled={lookupBusy === true}
                    icon={Search01Icon}
                    onPress={onLookup}
                />
            ) : null}
            {onDelete ? (
                <SheetHeaderIconButton
                    accessibilityLabel={deleteLabel ?? ""}
                    destructive
                    disabled={deleteBlocked}
                    icon={Delete02Icon}
                    onPress={onDelete}
                />
            ) : null}
        </SheetHeader>
    );
}
