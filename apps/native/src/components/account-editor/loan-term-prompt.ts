import { Alert } from "react-native";

import { useTranslation } from "@/i18n/context";

import { readLoanTerm } from "./loan-term";

/** Android has no `Alert.prompt`, so its sibling draws a Compose dialog. */
export function useLoanTermPrompt(text: string, onSave: (text: string) => void) {
    const t = useTranslation();

    const open = () => {
        Alert.prompt(
            t("loans.field.termTitle"),
            undefined,
            [
                { style: "cancel", text: t("common.cancel") },
                {
                    onPress: (next?: string) => {
                        const term = readLoanTerm(next ?? "");
                        if (term === undefined || term === null) {
                            Alert.alert(t("loans.field.termTitle"), t("loans.field.termInvalid"));
                            return;
                        }
                        onSave(String(term));
                    },
                    text: t("common.save"),
                },
            ],
            "plain-text",
            text,
            "number-pad"
        );
    };

    return { dialog: null, open };
}
