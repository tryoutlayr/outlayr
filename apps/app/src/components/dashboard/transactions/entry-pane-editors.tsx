import Note01Icon from "@hugeicons/core-free-icons/Note01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useOnUnmount, useWhen } from "@outlayr/shared/lifecycle";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { EditRefusal } from "@/lib/bulk-writes";
import type { Doc } from "@/lib/entry-writes";

import { useRefusalText } from "./entry-pane-commit";
import type { EntryCommit } from "./entry-pane-commit";

const loadForms = () => import("./entry-pane-forms");
type FormsModule = Awaited<ReturnType<typeof loadForms>>;

function useFormsModule(open: boolean) {
    const [forms, setForms] = useState<FormsModule | null>(null);
    useWhen(open && forms === null, () => {
        let live = true;
        void loadForms().then((module) => {
            if (live) {
                setForms(() => module);
            }
        });
        return () => {
            live = false;
        };
    });
    return forms;
}

const TOKEN_TRIGGER =
    "group rounded-app-sm hover:bg-app-hover focus-visible:ring-ring/30 data-popup-open:text-app-tint data-popup-open:underline data-popup-open:decoration-app-tint data-popup-open:decoration-1 data-popup-open:underline-offset-4 inline-flex max-w-full min-w-0 items-center gap-1 outline-none focus-visible:ring-3";
const POPOVER = "w-[23rem] max-w-[calc(100vw-2rem)] p-3.5";

export { useEntryCommit } from "./entry-pane-commit";
export type { EntryCommit } from "./entry-pane-commit";

interface AmountEditorProps {
    children: ReactNode;
    commit: EntryCommit;
    doc: Doc;
}

export function AmountEditor({ children, commit, doc }: AmountEditorProps) {
    const [open, setOpen] = useState(false);
    const cancelledRef = useRef(false);
    const forms = useFormsModule(open);
    const { form } = useIntlayer("dashboard-transactions");
    return (
        <Popover
            onOpenChange={(next, details) => {
                if (next) {
                    cancelledRef.current = false;
                    setOpen(true);
                    return;
                }
                if (details.reason === "escape-key") {
                    cancelledRef.current = true;
                }
                setOpen(false);
            }}
            open={open}
        >
            <PopoverTrigger className={`${TOKEN_TRIGGER} justify-end text-end`} title={form.amount.value}>
                {children}
                <span className="sr-only">{form.amount.value}</span>
            </PopoverTrigger>
            <PopoverContent align="end" className={POPOVER} sideOffset={6}>
                {forms ? (
                    <forms.AmountForm
                        cancelledRef={cancelledRef}
                        commit={commit}
                        doc={doc}
                        onClose={() => setOpen(false)}
                    />
                ) : null}
            </PopoverContent>
        </Popover>
    );
}

interface DateEditorProps {
    children: ReactNode;
    commit: EntryCommit;
    doc: Doc;
}

export function DateEditor({ children, commit, doc }: DateEditorProps) {
    const [open, setOpen] = useState(false);
    const cancelledRef = useRef(false);
    const forms = useFormsModule(open);
    const { detail } = useIntlayer("dashboard-transactions");
    return (
        <Popover
            onOpenChange={(next, details) => {
                if (next) {
                    cancelledRef.current = false;
                    setOpen(true);
                    return;
                }
                if (details.reason === "escape-key") {
                    cancelledRef.current = true;
                }
                setOpen(false);
            }}
            open={open}
        >
            <PopoverTrigger className={`${TOKEN_TRIGGER} -mx-1 -my-0.5 px-1 py-0.5`} title={detail.date.value}>
                {children}
            </PopoverTrigger>
            <PopoverContent
                align="start"
                className="w-[30.875rem] max-w-[calc(100vw-2rem)] p-3.5 transition-none"
                sideOffset={6}
            >
                {forms ? (
                    <forms.DateForm
                        cancelledRef={cancelledRef}
                        commit={commit}
                        doc={doc}
                        onClose={() => setOpen(false)}
                    />
                ) : null}
            </PopoverContent>
        </Popover>
    );
}

interface NoteFactProps {
    commit: EntryCommit;
    details: string;
    label: string;
    placeholder: string;
}

/** The note reads as text and edits in place; blur, Enter and unmount save what is typed. */
export function NoteFact({ commit, details, label, placeholder }: NoteFactProps) {
    const refusalText = useRefusalText();
    const [editing, setEditing] = useState(false);
    const [text, setText] = useState(details);
    const [problem, setProblem] = useState<EditRefusal | null>(null);
    const [flash, setFlash] = useState(false);
    const settled = useRef(false);
    const input = useRef<HTMLTextAreaElement>(null);
    useWhen(editing, () => {
        input.current?.focus();
        input.current?.select();
    });
    const save = () => {
        if (settled.current) {
            return true;
        }
        if (text === details) {
            settled.current = true;
            setEditing(false);
            return true;
        }
        const refusal = commit(() => ({ details: text }));
        if (refusal !== null) {
            setProblem(refusal);
            return false;
        }
        settled.current = true;
        setFlash(true);
        setEditing(false);
        return true;
    };
    useOnUnmount(() => {
        if (editing && !settled.current && text !== details) {
            commit(() => ({ details: text }));
        }
    });
    if (editing) {
        return (
            <span className="inline-flex max-w-full min-w-0 items-center gap-1.5">
                <HugeiconsIcon aria-hidden className="text-muted-foreground shrink-0" icon={Note01Icon} size={15} />
                <textarea
                    aria-label={label}
                    className="text-app-body text-app-ink field-sizing-content max-w-full min-w-24 resize-none bg-transparent outline-none"
                    onBlur={save}
                    onChange={(event) => {
                        setText(event.target.value);
                        setProblem(null);
                    }}
                    onKeyDown={(event) => {
                        if (event.key === "Escape") {
                            event.preventDefault();
                            event.stopPropagation();
                            settled.current = true;
                            setText(details);
                            setProblem(null);
                            setEditing(false);
                            return;
                        }
                        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                            event.preventDefault();
                            save();
                        }
                    }}
                    ref={input}
                    rows={1}
                    value={text}
                />
                {problem === null ? null : (
                    <span className="text-app-warn text-app-label" role="alert">
                        {refusalText(problem)}
                    </span>
                )}
            </span>
        );
    }
    return (
        <button
            className="text-app-label rounded-app-sm focus-visible:ring-ring/30 inline-flex min-h-6 max-w-full min-w-0 items-center gap-1.5 outline-none focus-visible:ring-3"
            onClick={() => {
                settled.current = false;
                setFlash(false);
                setText(details);
                setProblem(null);
                setEditing(true);
            }}
            type="button"
        >
            <HugeiconsIcon aria-hidden className="text-muted-foreground shrink-0" icon={Note01Icon} size={15} />
            <span className={`text-muted-foreground hover:text-app-ink truncate${flash ? " app-tx-saved" : ""}`}>
                {details.trim() === "" ? placeholder : details}
            </span>
        </button>
    );
}
