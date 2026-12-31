import { useOnChange } from "@outlayr/shared/lifecycle";
import { useId, useState } from "react";
import { useIntlayer } from "react-intlayer";

import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DialogFrame } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

import { nameTaken, viewName } from "./saved-views";
import type { SavedView } from "./saved-views";

export type ViewDialog =
    | { kind: "delete"; view: SavedView }
    | { kind: "rename"; view: SavedView }
    | { kind: "save"; filters: readonly string[] };

interface NameFormProps {
    filters: readonly string[] | null;
    initial: string;
    open: boolean;
    onCancel: () => void;
    onSubmit: (name: string, keepSort: boolean) => void;
    except: string | null;
    title: string;
    submit: string;
    views: readonly SavedView[];
}

function NameForm({ except, filters, initial, onCancel, onSubmit, open, submit, title, views }: NameFormProps) {
    const { views: words } = useIntlayer("dashboard-ledger");
    const [name, setName] = useState(initial);
    const [keepSort, setKeepSort] = useState(true);
    const [tried, setTried] = useState(false);
    useOnChange([open], ([next]) => {
        if (next) {
            setName(initial);
            setKeepSort(true);
            setTried(false);
        }
        return undefined;
    });
    const formId = useId();
    const empty = viewName(name) === "";
    const taken = !empty && nameTaken(views, name, except);
    let error: string | null = null;
    if (taken) {
        error = words.taken.value;
    } else if (tried && empty) {
        error = words.nameRequired.value;
    }
    const commit = () => {
        setTried(true);
        if (!empty && !taken) {
            onSubmit(name, keepSort);
        }
    };
    return (
        <DialogFrame
            footer={
                <>
                    <Button onClick={onCancel} type="button" variant="secondary">
                        {words.cancel}
                    </Button>
                    <Button disabled={taken} form={formId} type="submit">
                        {submit}
                    </Button>
                </>
            }
            onOpenChange={(next) => (next ? null : onCancel())}
            open={open}
            title={title}
        >
            <form
                className="flex flex-col gap-4"
                id={formId}
                noValidate
                onSubmit={(event) => {
                    event.preventDefault();
                    commit();
                }}
            >
                <label className="flex flex-col gap-1.5">
                    <span className="text-app-label text-muted-foreground">{words.name}</span>
                    <Input
                        autoFocus
                        aria-invalid={error ? true : undefined}
                        maxLength={40}
                        onChange={(event) => setName(event.target.value)}
                        value={name}
                    />
                    {error ? (
                        <span className="text-destructive text-app-label" role="alert">
                            {error}
                        </span>
                    ) : null}
                </label>
                {filters === null ? null : (
                    <>
                        <div className="border-border flex min-h-10 items-center justify-between gap-3 border-t pt-3">
                            <span className="text-app-label text-muted-foreground shrink-0">{words.filters}</span>
                            {filters.length === 0 ? (
                                <span className="text-muted-foreground text-app-label min-w-0 text-end">
                                    {words.noFilters}
                                </span>
                            ) : (
                                <span className="text-app-body min-w-0 text-end wrap-anywhere">
                                    {filters.join(", ")}
                                </span>
                            )}
                        </div>
                        <label className="border-border flex min-h-11 items-center justify-between gap-3 border-t pt-3">
                            <span className="text-app-body">{words.keepSort}</span>
                            <Switch checked={keepSort} onCheckedChange={setKeepSort} />
                        </label>
                    </>
                )}
            </form>
        </DialogFrame>
    );
}

interface ViewDialogsProps {
    dialog: ViewDialog | null;
    entries: (view: SavedView) => number;
    onClose: () => void;
    onDelete: (view: SavedView) => void;
    onRename: (view: SavedView, name: string) => void;
    onSave: (name: string, keepSort: boolean) => void;
    views: readonly SavedView[];
}

export function ViewDialogs({ dialog, entries, onClose, onDelete, onRename, onSave, views }: ViewDialogsProps) {
    const { views: words } = useIntlayer("dashboard-ledger");
    const naming = dialog?.kind === "save" || dialog?.kind === "rename";
    const deleteOpen = dialog?.kind === "delete";
    const [shown, setShown] = useState<ViewDialog | null>(dialog);
    const [started, setStarted] = useState(dialog !== null);
    if (dialog !== null && dialog !== shown) {
        setShown(dialog);
    }
    if (dialog !== null && !started) {
        setStarted(true);
    }
    if (!started || shown === null) {
        return null;
    }
    const namingDialog = shown.kind === "save" || shown.kind === "rename" ? shown : null;
    const deleteDialog = shown.kind === "delete" ? shown : null;
    return (
        <>
            {namingDialog ? (
                <NameForm
                    except={namingDialog.kind === "rename" ? namingDialog.view.id : null}
                    filters={namingDialog.kind === "save" ? namingDialog.filters : null}
                    initial={namingDialog.kind === "rename" ? namingDialog.view.name : ""}
                    onCancel={onClose}
                    onSubmit={(name, keepSort) => {
                        if (namingDialog.kind === "rename") {
                            onRename(namingDialog.view, name);
                        } else {
                            onSave(name, keepSort);
                        }
                    }}
                    open={naming}
                    submit={namingDialog.kind === "rename" ? words.saveName.value : words.save.value}
                    title={namingDialog.kind === "rename" ? words.renameTitle.value : words.save.value}
                    views={views}
                />
            ) : null}
            <ConfirmDialog
                action={words.delete}
                body={deleteDialog ? words.deleteBody({ count: String(entries(deleteDialog.view)) }) : null}
                cancel={words.cancel}
                onAction={() => {
                    if (deleteDialog) {
                        onDelete(deleteDialog.view);
                    }
                }}
                onOpenChange={(open) => (open ? null : onClose())}
                open={deleteOpen}
                title={deleteDialog ? words.deleteTitle({ name: deleteDialog.view.name }) : null}
                tone="destructive"
            />
        </>
    );
}
