import { Stack } from "expo-router";

import { toolbarDrawable } from "@/components/toolbar-icon-sources";
import { toolbarIcon } from "@/components/toolbar-icons";
import { useTranslation } from "@/i18n/context";

import type { ReviewToolbarProps } from "./review-toolbar";

export type { ReviewToolbarProps } from "./review-toolbar";

/** See the Android `BudgetDetailToolbar`: glyphs are images, and the toolbar takes no tint. */
export function ReviewToolbar({ onDelete, onEdit }: ReviewToolbarProps) {
    const t = useTranslation();
    return (
        <Stack.Toolbar placement="right">
            <Stack.Toolbar.Menu accessibilityLabel={t("settings.bankEmails.entryActions")}>
                <Stack.Toolbar.Icon {...toolbarIcon("more")} />
                <Stack.Toolbar.MenuAction onPress={onEdit}>{t("common.edit")}</Stack.Toolbar.MenuAction>
                <Stack.Toolbar.MenuAction
                    destructive
                    icon={toolbarDrawable("delete")}
                    iconRenderingMode="template"
                    onPress={onDelete}
                >
                    {t("common.delete")}
                </Stack.Toolbar.MenuAction>
            </Stack.Toolbar.Menu>
        </Stack.Toolbar>
    );
}
