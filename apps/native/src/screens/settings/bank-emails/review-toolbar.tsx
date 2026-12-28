import { Stack } from "expo-router";

import { toolbarIcon } from "@/components/toolbar-icons";
import { useTranslation } from "@/i18n/context";

export interface ReviewToolbarProps {
    onDelete: () => void;
    onEdit: () => void;
}

export function ReviewToolbar({ onDelete, onEdit }: ReviewToolbarProps) {
    const t = useTranslation();
    return (
        <Stack.Toolbar placement="right">
            <Stack.Toolbar.Menu accessibilityLabel={t("settings.bankEmails.entryActions")}>
                <Stack.Toolbar.Icon {...toolbarIcon("more")} />
                <Stack.Toolbar.MenuAction icon="pencil" onPress={onEdit}>
                    {t("common.edit")}
                </Stack.Toolbar.MenuAction>
                <Stack.Toolbar.MenuAction destructive icon="trash" onPress={onDelete}>
                    {t("common.delete")}
                </Stack.Toolbar.MenuAction>
            </Stack.Toolbar.Menu>
        </Stack.Toolbar>
    );
}
