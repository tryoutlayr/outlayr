import { HugeiconsIcon } from "@hugeicons/react-native";
import { useRef, useState } from "react";
import { Pressable, Text } from "react-native";

import { useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

import { NoteField } from "./note-field";
import { FACT_GLYPHS } from "./sentence/fact-glyphs";

const PROMPT_ICON = 15;

interface EntryNoteOptions {
    contentWidth: number;
    hidden: boolean;
    onEdit: () => void;
    seeded: string;
}

export function useEntryNote({ contentWidth, hidden, onEdit, seeded }: EntryNoteOptions) {
    const t = useTranslation();
    const colors = useColors();
    // The note lives in a ref: lifting it to state would re-render the SwiftUI `Host` per keystroke. The merchant name
    // has two editors, so it is a form field, read only through `Subscribe` for the same reason.
    const notesRef = useRef(seeded);
    const edited = useRef(false);
    const [open, setOpen] = useState(seeded.length > 0);
    const [asked, setAsked] = useState(false);
    const [summary, setSummary] = useState(seeded);
    const [focused, setFocused] = useState(false);

    const replace = (next: string) => {
        notesRef.current = next;
        setSummary(next);
        setOpen(next.length > 0);
    };

    // The resting sheet hides the field, so the sentence carries the note there.
    const line = hidden && summary.length > 0 ? t("transaction.sentence.extra.note", { note: summary }) : null;

    const item =
        open && !hidden ? (
            <NoteField
                autoFocus={asked}
                defaultValue={summary}
                label={t("transaction.field.notes")}
                onChange={(next) => {
                    if (next === notesRef.current) {
                        return;
                    }
                    edited.current = true;
                    notesRef.current = next;
                    onEdit();
                }}
                onFocusChange={(next) => {
                    setFocused(next);
                    if (!next) {
                        setAsked(false);
                        setSummary(notesRef.current);
                        setOpen(notesRef.current.trim().length > 0);
                    }
                }}
                placeholder={t("transaction.field.notesPlaceholder")}
                reveal={asked}
                width={contentWidth}
            />
        ) : null;

    const prompt =
        open || hidden ? null : (
            <Pressable
                accessibilityLabel={t("transaction.sentence.add.label", { fact: t("transaction.sentence.add.note") })}
                accessibilityRole="button"
                className="flex-row items-center gap-[7px] self-start py-1"
                hitSlop={8}
                onPress={() => {
                    setAsked(true);
                    setOpen(true);
                }}
            >
                <HugeiconsIcon color={colors.muted} icon={FACT_GLYPHS.note.unset} size={PROMPT_ICON} />
                <Text
                    className="font-sans-medium text-muted text-[15px] leading-[21px]"
                    style={{ textDecorationLine: "underline", textDecorationStyle: "dotted" }}
                >
                    {t("transaction.sentence.notePrompt")}
                </Text>
            </Pressable>
        );

    // An unmounting input never blurs: focus is gated on the item.
    return {
        edited: () => edited.current,
        focused: focused && item !== null,
        item,
        line,
        prompt,
        read: () => notesRef.current,
        replace,
    };
}
