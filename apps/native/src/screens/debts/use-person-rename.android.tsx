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

const TEXT_FONT = { fontFamily: "GoogleSansFlex_400Regular" } as const;
const TITLE_FONT = { ...TEXT_FONT, typography: "headlineSmall" } as const;
const LABEL_FONT = { fontFamily: "GoogleSansFlex_500Medium" } as const;

/** Android has no Alert.prompt. */
export function usePersonRename(current: string, onSave: (next: string) => void) {
    const [renaming, setRenaming] = useState(false);
    const rename = (next: string) => {
        setRenaming(false);
        onSave(next);
    };

    return {
        dialog: renaming ? <RenameDialog name={current} onCancel={() => setRenaming(false)} onSave={rename} /> : null,
        open: () => setRenaming(true),
    };
}

function RenameDialog({
    name,
    onCancel,
    onSave,
}: {
    name: string;
    onCancel: () => void;
    onSave: (name: string) => void;
}) {
    const t = useTranslation();
    const text = useNativeState(name);
    const [draft, setDraft] = useState(name);

    return (
        <MaterialHost>
            <AlertDialog onDismissRequest={onCancel}>
                <AlertDialog.Title>
                    <ComposeText style={TITLE_FONT}>{t("debts.person.rename")}</ComposeText>
                </AlertDialog.Title>
                <AlertDialog.Text>
                    <OutlinedTextField
                        autoFocus
                        keyboardActions={{ onDone: onSave }}
                        keyboardOptions={{ capitalization: "words", imeAction: "done" }}
                        modifiers={[fillMaxWidth()]}
                        onValueChange={setDraft}
                        singleLine
                        textStyle={TEXT_FONT}
                        value={text}
                    />
                </AlertDialog.Text>
                <AlertDialog.ConfirmButton>
                    <TextButton enabled={draft.trim() !== ""} onClick={() => onSave(draft)}>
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
