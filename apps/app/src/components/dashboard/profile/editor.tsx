import { HugeiconsIcon } from "@hugeicons/react";
import { useTimers } from "@outlayr/shared/lifecycle";
import { useDbClient } from "@tanstack/react-db";
import { Dialog } from "panelui-web/dialog";
import { useId, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { usePresetLabel } from "@/components/dashboard/settings/categories/preset-label";
import { useDirtyGuard } from "@/components/dashboard/settings/draft-guard";
import { Choice, Swatches } from "@/components/dashboard/settings/parts";
import { CATEGORY_ICONS } from "@/components/ledger/category-icons";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { DialogContent } from "@/components/ui/dialog-content";
import { Field, FieldLabel } from "@/components/ui/field";
import { FormError } from "@/components/ui/form-error";
import { Input } from "@/components/ui/input";
import { useLedgerSettings, useMetaValue } from "@/lib/ledger-settings";
import { profileOf } from "@/lib/ledger-write";
import {
    DEFAULT_PROFILE_COLOR,
    DEFAULT_PROFILE_ICON,
    PROFILE_COLORS,
    PROFILE_EMOJI,
    PROFILE_ICON_KEYS,
} from "@/lib/profile-look";
import type { LedgerProfile } from "@/lib/profile-registry";
import { createProfile, saveProfile } from "@/lib/profile-writes";
import { settleJob } from "@/lib/settle";
import { cn } from "@/lib/utils";

import { ProfileTile } from "./tile";

const CELL =
    "grid size-8 place-items-center rounded-app-sm border text-app-body transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none";

function IconGrid({ onPick, selected }: { onPick: (key: string) => void; selected: string | null }) {
    const copy = useIntlayer("profiles");
    return (
        <div className="grid grid-cols-[repeat(auto-fill,2rem)] gap-1">
            {PROFILE_ICON_KEYS.map((key) => {
                const glyph = CATEGORY_ICONS.get(key) ?? CATEGORY_ICONS.get(DEFAULT_PROFILE_ICON);
                return (
                    <button
                        aria-label={copy.iconNames[key].value}
                        aria-pressed={selected === key}
                        className={cn(
                            CELL,
                            "text-app-muted hover:bg-app-fill hover:text-app-ink",
                            selected === key && "bg-app-fill text-app-ink border-app-strong"
                        )}
                        key={key}
                        onClick={() => onPick(key)}
                        type="button"
                    >
                        {glyph ? <HugeiconsIcon icon={glyph} size={16} strokeWidth={1.8} /> : null}
                    </button>
                );
            })}
        </div>
    );
}

function EmojiGrid({ onPick, selected }: { onPick: (emoji: string) => void; selected: string | null }) {
    return (
        <div className="grid grid-cols-[repeat(auto-fill,2rem)] gap-1">
            {PROFILE_EMOJI.map((emoji) => (
                <button
                    aria-label={emoji}
                    aria-pressed={selected === emoji}
                    className={cn(
                        CELL,
                        "hover:bg-app-fill text-base",
                        selected === emoji && "bg-app-fill border-app-strong"
                    )}
                    key={emoji}
                    onClick={() => onPick(emoji)}
                    type="button"
                >
                    {emoji}
                </button>
            ))}
        </div>
    );
}

export function ProfileEditor({
    onClose,
    onCreated,
    open,
    profiles,
    target,
}: {
    onClose: () => void;
    onCreated?: (profileId: string) => void;
    open: boolean;
    profiles: readonly LedgerProfile[];
    target: LedgerProfile | null;
}) {
    const copy = useIntlayer("profiles");
    const { frame } = useIntlayer("dashboard-settings");
    const { form: formCopy } = useIntlayer("dashboard-shell").loadError;
    const { currency } = useLedgerSettings();
    const activeProfile = profileOf(useDbClient());
    // A profile someone shared with you keeps its owner's zone, which is not yours to copy.
    const ownLedger = activeProfile === null || profiles.some((profile) => profile.id === activeProfile);
    const shownZone = useMetaValue("homeTimeZone");
    const homeTimeZone = ownLedger ? shownZone : null;
    const categoryLabel = usePresetLabel();
    const formId = useId();
    const timers = useTimers();
    const nameInput = useRef<HTMLInputElement>(null);
    const [name, setName] = useState(target?.name ?? "");
    const [color, setColor] = useState(target?.customColor ?? DEFAULT_PROFILE_COLOR);
    const [icon, setIcon] = useState<string | null>(target === null ? DEFAULT_PROFILE_ICON : target.icon);
    const [emoji, setEmoji] = useState<string | null>(target?.emoji ?? null);
    const [busy, setBusy] = useState(false);
    const [failed, setFailed] = useState(false);
    const [discardOpen, setDiscardOpen] = useState(false);
    const discardDecided = useRef(false);
    const editing = target !== null;
    const initialName = target?.name ?? "";
    const initialColor = target?.customColor ?? DEFAULT_PROFILE_COLOR;
    const initialIcon = target === null ? DEFAULT_PROFILE_ICON : target.icon;
    const initialEmoji = target?.emoji ?? null;
    const dirty = name !== initialName || color !== initialColor || icon !== initialIcon || emoji !== initialEmoji;
    useDirtyGuard({
        dirty: open && dirty,
        field: "profile.name",
        name: name.trim() === "" ? copy.newProfile.value : name.trim(),
    });
    const look = { color, emoji, icon, imageKey: emoji === null && icon === null ? (target?.imageKey ?? null) : null };
    const requestClose = () => {
        if (dirty) {
            setDiscardOpen(true);
            return;
        }
        onClose();
    };
    const focusName = () => {
        timers.frame(() => nameInput.current?.focus());
    };

    const switchTab = (next: string) => {
        if (next === "emoji") {
            setEmoji((current) => current ?? PROFILE_EMOJI[0]);
            setIcon(null);
            return;
        }
        setIcon((current) => current ?? DEFAULT_PROFILE_ICON);
        setEmoji(null);
    };

    const submit = (event: FormEvent) => {
        event.preventDefault();
        const trimmed = name.trim();
        if (trimmed === "" || busy) {
            return;
        }
        setBusy(true);
        setFailed(false);
        const identity = { color, emoji, icon };
        return settleJob(
            async () => {
                if (target === null) {
                    const id = await createProfile(profiles, {
                        categoryLabel,
                        currency,
                        homeTimeZone,
                        identity,
                        name: trimmed,
                    });
                    onClose();
                    onCreated?.(id);
                    return;
                }
                await saveProfile(target, { identity, name: trimmed });
                onClose();
            },
            { done: () => setBusy(false), failed: () => setFailed(true) }
        );
    };

    let submitLabel: ReactNode;
    if (failed) {
        submitLabel = formCopy.tryAgain;
    } else if (editing) {
        submitLabel = copy.save;
    } else {
        submitLabel = copy.create;
    }
    return (
        <>
            <Dialog
                onOpenChange={(next) => {
                    if (next || busy) {
                        return;
                    }
                    requestClose();
                }}
                open={open}
            >
                <DialogContent size="md">
                    <Dialog.Header>
                        <Dialog.Title>{editing ? copy.edit : copy.newProfile}</Dialog.Title>
                    </Dialog.Header>
                    <Dialog.Body>
                        <form className="flex flex-col gap-4" id={formId} onSubmit={submit}>
                            <div className="flex items-start gap-3">
                                <ProfileTile look={look} size="xl" />
                                <Field className="min-w-0 flex-1 gap-1.5" data-setting-field="profile.name">
                                    <FieldLabel htmlFor={`${formId}-name`}>{copy.name}</FieldLabel>
                                    <Input
                                        autoFocus
                                        className="max-sm:text-base"
                                        id={`${formId}-name`}
                                        maxLength={40}
                                        onChange={(event) => setName(event.target.value)}
                                        placeholder={copy.namePlaceholder.value}
                                        ref={nameInput}
                                        value={name}
                                    />
                                </Field>
                            </div>
                            <div className="flex flex-col gap-2">
                                <Choice
                                    label={copy.icon.value}
                                    onChange={switchTab}
                                    options={[
                                        { label: copy.icon, value: "icon" },
                                        { label: copy.emoji, value: "emoji" },
                                    ]}
                                    value={emoji === null ? "icon" : "emoji"}
                                />
                                {emoji === null ? (
                                    <IconGrid onPick={setIcon} selected={icon} />
                                ) : (
                                    <EmojiGrid onPick={setEmoji} selected={emoji} />
                                )}
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <FieldLabel>{copy.color}</FieldLabel>
                                <Swatches
                                    className="grid grid-cols-6 gap-2"
                                    label={copy.color.value}
                                    onChange={setColor}
                                    options={PROFILE_COLORS.map((value, index) => ({
                                        color: value,
                                        label: copy.colorSwatch({
                                            position: String(index + 1),
                                            total: String(PROFILE_COLORS.length),
                                        }).value,
                                        value,
                                    }))}
                                    value={color}
                                />
                            </div>
                        </form>
                    </Dialog.Body>
                    <Dialog.Footer className="max-sm:flex-wrap max-sm:*:basis-auto">
                        {failed ? (
                            <FormError>{formCopy.saveFailed}</FormError>
                        ) : (
                            <Button onClick={onClose} type="button" variant="outline">
                                {copy.cancel}
                            </Button>
                        )}
                        <Button
                            className="h-auto min-h-9 max-w-full py-2 whitespace-normal"
                            disabled={name.trim() === "" || busy}
                            form={formId}
                            type="submit"
                        >
                            {submitLabel}
                        </Button>
                    </Dialog.Footer>
                </DialogContent>
            </Dialog>
            <ConfirmDialog
                action={frame.discard}
                body={target === null ? frame.discardBodyGeneric : frame.discardBody({ name: target.name })}
                cancel={copy.cancel}
                onAction={() => {
                    discardDecided.current = true;
                    setDiscardOpen(false);
                    onClose();
                }}
                onOpenChange={(next) => {
                    if (next) {
                        return;
                    }
                    setDiscardOpen(false);
                    if (discardDecided.current) {
                        discardDecided.current = false;
                        return;
                    }
                    if (discardOpen) {
                        focusName();
                    }
                }}
                open={discardOpen}
                title={frame.discardTitle}
                tone="destructive"
            />
        </>
    );
}
