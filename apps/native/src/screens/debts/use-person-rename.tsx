import { Alert } from "react-native";

import { useTranslation } from "@/i18n/context";

export function usePersonRename(current: string, onSave: (next: string) => void) {
    const t = useTranslation();
    const open = () =>
        Alert.prompt(
            t("debts.person.rename"),
            undefined,
            [
                { style: "cancel", text: t("common.cancel") },
                {
                    onPress: (next?: string) => onSave(next ?? ""),
                    text: t("common.save"),
                },
            ],
            "plain-text",
            current
        );

    return { dialog: null, open };
}
