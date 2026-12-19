import {
    AlertDialog,
    OutlinedTextField,
    Text as ComposeText,
    TextButton,
    useNativeState,
} from "@expo/ui/jetpack-compose";
import { fillMaxWidth } from "@expo/ui/jetpack-compose/modifiers";
import { useState } from "react";

import { MaterialHost } from "@/components/material-host";
import { useTranslation } from "@/i18n/context";
import { useMaterialColors } from "@/theme/use-material-colors";

import { readLoanTerm } from "./loan-term";

const TEXT_FONT = { fontFamily: "GoogleSansFlex_400Regular" } as const;
const TITLE_FONT = { ...TEXT_FONT, typography: "headlineSmall" } as const;
const LABEL_FONT = { fontFamily: "GoogleSansFlex_500Medium" } as const;

export function useLoanTermPrompt(text: string, onSave: (text: string) => void) {
    const [editing, setEditing] = useState(false);
    return {
        dialog: editing ? (
            <LoanTermDialog
                current={text}
                onCancel={() => setEditing(false)}
                onSave={(next) => {
                    setEditing(false);
                    onSave(next);
                }}
            />
        ) : null,
        open: () => setEditing(true),
    };
}

function LoanTermDialog({
    current,
    onCancel,
    onSave,
}: {
    current: string;
    onCancel: () => void;
    onSave: (text: string) => void;
}) {
    const t = useTranslation();
    const m3 = useMaterialColors();
    const [text, setText] = useState(current);
    const native = useNativeState(text);
    const term = readLoanTerm(text);

    const submit = () => {
        if (term === null || term === undefined) {
            return;
        }
        onSave(String(term));
    };

    return (
        <MaterialHost>
            <AlertDialog onDismissRequest={onCancel}>
                <AlertDialog.Title>
                    <ComposeText style={TITLE_FONT}>{t("loans.field.termTitle")}</ComposeText>
                </AlertDialog.Title>
                <AlertDialog.Text>
                    <OutlinedTextField
                        autoFocus
                        keyboardActions={{ onDone: submit }}
                        keyboardOptions={{ keyboardType: "number" }}
                        modifiers={[fillMaxWidth()]}
                        onValueChange={setText}
                        singleLine
                        textStyle={TEXT_FONT}
                        value={native}
                    >
                        <OutlinedTextField.Label>
                            <ComposeText style={LABEL_FONT}>{t("loans.field.termTitle")}</ComposeText>
                        </OutlinedTextField.Label>
                    </OutlinedTextField>
                    {term === undefined ? (
                        <ComposeText color={m3.error} style={TEXT_FONT}>
                            {t("loans.field.termInvalid")}
                        </ComposeText>
                    ) : null}
                </AlertDialog.Text>
                <AlertDialog.ConfirmButton>
                    <TextButton enabled={term !== null && term !== undefined} onClick={submit}>
                        <ComposeText style={LABEL_FONT}>{t("common.save")}</ComposeText>
                    </TextButton>
                </AlertDialog.ConfirmButton>
                <AlertDialog.DismissButton>
                    <TextButton onClick={onCancel}>
                        <ComposeText style={LABEL_FONT}>{t("common.cancel")}</ComposeText>
                    </TextButton>
                </AlertDialog.DismissButton>
            </AlertDialog>
        </MaterialHost>
    );
}
