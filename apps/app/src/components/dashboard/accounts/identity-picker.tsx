import AlertCircleIcon from "@hugeicons/core-free-icons/AlertCircleIcon";
import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import CircleXIcon from "@hugeicons/core-free-icons/CircleXIcon";
import Link01Icon from "@hugeicons/core-free-icons/Link01Icon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { institutionById, searchInstitutions } from "@outlayr/money/institution-map";
import { readIdentityLink } from "@outlayr/shared/identity-link";
import { useOnUnmount, useTimers } from "@outlayr/shared/lifecycle";
import { useRef, useState } from "react";
import type { ChangeEvent, KeyboardEvent, ReactNode, RefObject } from "react";
import { useIntlayer } from "react-intlayer";

import { CATEGORY_ICONS } from "@/components/ledger/category-icons";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerClose, DrawerContent, DrawerHeader, DrawerTitle, DrawerTrigger } from "@/components/ui/drawer";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Kbd } from "@/components/ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tabs, TabsContent, TabsList, TabsPanels, TabsTrigger } from "@/components/ui/tabs";
import { checkIdentityLinkLogo } from "@/lib/logo-link";
import { logoUrl } from "@/lib/photo-src";
import { UnreadablePhotoError, useUploadPhoto } from "@/lib/photo-upload";
import { cn } from "@/lib/utils";
import { useViewport } from "@/lib/viewport";

import { Glyph } from "./glyph";

export interface Identity {
    color: string | null;
    emoji: string | null;
    icon: string | null;
    /** A `merchants/<domain>` logo or an uploaded photo's key. */
    imageKey: string | null;
    /** A url to show `imageKey` with before the ledger has minted one. */
    preview: string | null;
}

export const logoIdentity = (domain: string): Identity => ({
    color: null,
    emoji: null,
    icon: null,
    imageKey: `merchants/${domain}`,
    preview: logoUrl(domain),
});

const ICONS = [
    "CreditCard",
    "Bank",
    "Wallet01",
    "Safe",
    "Coins01",
    "MoneyReceive01",
    "Home01",
    "Car01",
    "Mortarboard01",
    "Airplane01",
] as const;
// The tile lies on the panel, so a picked colour tints it and draws the glyph.
const tinted = (color: string) => ({
    background: `color-mix(in oklab, ${color} 22%, var(--card))`,
    color: `color-mix(in oklab, ${color} 70%, white)`,
});

const PICK = "text-app-muted aria-pressed:bg-app-hover aria-pressed:text-app-ink rounded-app-sm h-8.5 w-full text-base";

const COLORS = ["#B26C43", "#53915A", "#4D84BD", "#7C76BC", "#B16482", "#A97332"] as const;
const EMOJI = [
    "💵",
    "💳",
    "🏦",
    "💰",
    "🪙",
    "🐖",
    "💎",
    "🏠",
    "🚗",
    "🎓",
    "✈️",
    "🛒",
    "🎁",
    "🧾",
    "💼",
    "📈",
    "🌱",
    "⭐️",
    "🔒",
    "👛",
    "🧳",
] as const;

const TABS = ["logo", "icon", "emoji", "photo"] as const;
type Tab = (typeof TABS)[number];

const DEFAULT_LOGO_IDS = ["chase", "wise", "capital-one", "binance", "paypal"] as const;
const CHECK_DELAY_MS = 800;

function startTab({ emoji, icon }: Identity, handPicked: boolean): Tab {
    if (emoji) {
        return "emoji";
    }
    return handPicked && icon ? "icon" : "logo";
}

interface FoundLogo {
    source: "image" | "website";
    domain: string;
    imageKey: string;
    preview: string;
}
type LinkStatus =
    | { kind: "idle" }
    | { kind: "checking" }
    | ({ kind: "found" } & FoundLogo)
    | { kind: "refused"; platform: string }
    | { kind: "missing" };

type LogoItem = { domain: string; label: string } | { kind: "none"; label: string };

const PHOTO_SIDE = 512;
const PHOTO_QUALITY = 0.85;

/** A square JPEG, the shape native uploads, so a phone photo does not sync at full size. */
async function squarePhoto(file: File) {
    const bitmap = await createImageBitmap(file);
    const side = Math.min(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = PHOTO_SIDE;
    canvas.height = PHOTO_SIDE;
    canvas
        .getContext("2d")
        ?.drawImage(
            bitmap,
            (bitmap.width - side) / 2,
            (bitmap.height - side) / 2,
            side,
            side,
            0,
            0,
            PHOTO_SIDE,
            PHOTO_SIDE
        );
    bitmap.close();
    return new Promise<Blob>((resolve, reject) => {
        canvas.toBlob(
            (blob) => (blob ? resolve(blob) : reject(new Error("The photo could not be encoded"))),
            "image/jpeg",
            PHOTO_QUALITY
        );
    });
}

export function useUploadSquare() {
    const upload = useUploadPhoto();
    return async (file: File) => {
        const body = await squarePhoto(file).catch((cause: unknown) => {
            throw new UnreadablePhotoError({ cause });
        });
        return { key: await upload(body, "image/jpeg"), preview: URL.createObjectURL(body) };
    };
}

function IdentityMark({
    identity,
    initials,
    size = "sm",
}: {
    identity: Identity;
    initials: ReactNode;
    size?: "sm" | "lg";
}) {
    const glyph = identity.icon ? CATEGORY_ICONS.get(identity.icon) : undefined;
    const box = size === "lg" ? "size-9 rounded-app-sm" : "size-5 rounded-app-xs";
    if (identity.preview) {
        return <img alt="" className={cn(box, "flex-none bg-white object-cover")} src={identity.preview} />;
    }
    return (
        <span
            className={cn(
                box,
                "text-app-muted bg-app-fill flex flex-none items-center justify-center",
                size === "lg" ? "text-app-body" : "text-app-caption"
            )}
            style={identity.color ? tinted(identity.color) : undefined}
        >
            {glyph ? <Glyph icon={glyph} size={size === "lg" ? 20 : 14} /> : (identity.emoji ?? initials)}
        </span>
    );
}

function Swatches({ identity, onChange }: { identity: Identity; onChange: (identity: Identity) => void }) {
    return (
        <div className="mt-2.5 flex justify-between px-0.75">
            {COLORS.map((color) => (
                <Button
                    aria-label={color}
                    aria-pressed={identity.color === color}
                    key={color}
                    className="aria-pressed:ring-app-ink aria-pressed:ring-offset-app-float size-5 rounded-full aria-pressed:ring-2 aria-pressed:ring-offset-2"
                    onClick={() => onChange({ ...identity, color })}
                    size="icon-sm"
                    style={{ background: color }}
                    variant="ghost"
                />
            ))}
        </div>
    );
}

interface PanelProps {
    identity: Identity;
    initialTab: Tab;
    photoError: string;
    showHints: boolean;
    onChoose: (identity: Identity) => void;
    onClose: () => void;
}

function PickerPanel({ identity, initialTab, photoError, showHints, onChoose, onClose }: PanelProps) {
    const { flows } = useIntlayer("dashboard-accounts");
    const [tab, setTab] = useState<Tab>(initialTab);
    const [query, setQuery] = useState("");
    const [status, setStatus] = useState<LinkStatus>({ kind: "idle" });
    const [failed, setFailed] = useState(false);
    const [active, setActive] = useState(0);
    const upload = useUploadSquare();
    const fileInput = useRef<HTMLInputElement>(null);
    const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
    const ticket = useRef(0);
    const timers = useTimers();
    const parsed = readIdentityLink(query);
    const link = parsed.kind === "unreadable" ? null : parsed;
    const titles = {
        emoji: flows.emoji.value,
        icon: flows.icon.value,
        logo: flows.logo.value,
        photo: flows.photo.value,
    } as const;

    const cancelLookup = () => {
        ticket.current += 1;
        timers.clear();
    };

    useOnUnmount(() => {
        ticket.current += 1;
    });

    const lookUp = (input: string, delay: number) => {
        cancelLookup();
        const next = readIdentityLink(input);
        if (next.kind === "unreadable") {
            setStatus({ kind: "idle" });
            return;
        }
        if (next.kind === "refused") {
            setStatus({ kind: "refused", platform: next.platform });
            return;
        }
        setStatus({ kind: "checking" });
        const asked = ticket.current;
        timers.after(delay, () => {
            void checkIdentityLinkLogo(input)
                .then((result) => {
                    if (asked !== ticket.current) {
                        return;
                    }
                    if (result.kind === "missing") {
                        setStatus({ kind: "missing" });
                        return;
                    }
                    setStatus({
                        domain: result.domain,
                        imageKey: result.imageKey,
                        kind: "found",
                        preview: result.preview,
                        source: result.kind,
                    });
                })
                .catch(() => {
                    if (asked === ticket.current) {
                        setStatus({ kind: "missing" });
                    }
                });
        });
    };

    const reset = () => {
        cancelLookup();
        setQuery("");
        setStatus({ kind: "idle" });
        setFailed(false);
        setActive(0);
    };

    const changeQuery = (next: string) => {
        setQuery(next);
        const nextLink = readIdentityLink(next);
        if (nextLink.kind !== "unreadable") {
            setTab("logo");
        }
        setActive(0);
        lookUp(next, CHECK_DELAY_MS);
    };

    const clearQuery = () => {
        cancelLookup();
        setQuery("");
        setStatus({ kind: "idle" });
        setActive(0);
    };

    const choose = (next: Identity) => {
        reset();
        onChoose(next);
    };

    const applyLink = (found: Extract<LinkStatus, { kind: "found" }>) => {
        choose({
            color: null,
            emoji: null,
            icon: null,
            imageKey: found.imageKey,
            preview: found.preview,
        });
    };

    const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
        const input = event.target;
        const [file] = input.files ?? [];
        input.value = "";
        if (!file) {
            return;
        }
        setFailed(false);
        try {
            const { key, preview } = await upload(file);
            choose({ color: null, emoji: null, icon: null, imageKey: key, preview });
        } catch {
            setFailed(true);
        }
    };

    const defaultItems = DEFAULT_LOGO_IDS.flatMap((id) => {
        const row = institutionById(id);
        return row === null ? [] : [{ domain: row.domain, label: row.label }];
    });
    const results = query.trim() === "" ? defaultItems : searchInstitutions(query);
    const items: LogoItem[] = [...results, { kind: "none", label: flows.noLogo.value }];
    const current = Math.min(active, items.length - 1);
    const noneChosen = identity.imageKey === null && identity.icon === null && identity.emoji === null;
    const isChosen = (item: LogoItem) =>
        "kind" in item ? noneChosen : identity.imageKey === `merchants/${item.domain}`;

    const pickItem = (item: LogoItem) => {
        if ("kind" in item) {
            choose({ color: null, emoji: null, icon: null, imageKey: null, preview: null });
            return;
        }
        choose(logoIdentity(item.domain));
    };

    const focusItem = (index: number) => {
        const next = (index + items.length) % items.length;
        setActive(next);
        itemRefs.current[next]?.focus();
    };

    const onSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onClose();
            return;
        }
        if (tab !== "logo") {
            return;
        }
        if (link !== null) {
            if (event.key === "Enter") {
                event.preventDefault();
                if (status.kind === "found") {
                    applyLink(status);
                } else if (link.kind === "website") {
                    lookUp(query, 0);
                }
            }
            return;
        }
        if (event.key === "ArrowDown" || event.key === "ArrowRight") {
            event.preventDefault();
            setActive((current + 1 + items.length) % items.length);
            return;
        }
        if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
            event.preventDefault();
            setActive((current - 1 + items.length) % items.length);
            return;
        }
        if (event.key === "Enter") {
            event.preventDefault();
            const item = items[current];
            if (item) {
                pickItem(item);
            }
        }
    };

    const onItemKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
        if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onClose();
            return;
        }
        if (event.key === "ArrowRight" || event.key === "ArrowDown") {
            event.preventDefault();
            focusItem(index + 1);
            return;
        }
        if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
            event.preventDefault();
            focusItem(index - 1);
        }
    };

    const linkStatus = () => {
        if (status.kind === "checking") {
            return (
                <div className="flex items-center gap-3 px-1 py-2">
                    <span aria-hidden className="bg-app-fill rounded-app-sm size-9 flex-none" />
                    <span className="text-app-muted text-app-body">{flows.logoChecking}</span>
                </div>
            );
        }
        if (status.kind === "found") {
            const image = status.source === "image";
            return (
                <Button
                    className="bg-app-hover hover:bg-app-hover rounded-app-sm h-auto w-full justify-start gap-3 p-2.5 text-left font-normal"
                    onClick={() => applyLink(status)}
                    type="button"
                    variant="ghost"
                >
                    <img
                        alt=""
                        className="rounded-app-sm size-9 flex-none bg-white object-cover"
                        src={status.preview}
                    />
                    <span className="min-w-0 flex-1">
                        <span className="text-app-body text-app-ink block font-medium">
                            {image ? flows.imageFound : flows.logoFound}
                        </span>
                        <span className="text-app-label text-muted-foreground block truncate">{status.domain}</span>
                    </span>
                    <span className="text-app-label text-app-ink flex flex-none items-center gap-1 font-medium">
                        {image ? flows.useImage : flows.useLogo}
                        <Glyph icon={ArrowRight01Icon} size={14} />
                    </span>
                </Button>
            );
        }
        if (status.kind === "refused" || status.kind === "missing") {
            return (
                <div className="flex items-start gap-2.5 px-1 py-2">
                    <Glyph className="text-app-warn mt-0.5 shrink-0" icon={AlertCircleIcon} size={18} />
                    <span className="text-app-body text-app-ink">
                        {status.kind === "refused"
                            ? flows.platformOwnLogo({ platform: status.platform })
                            : flows.noLogoAtAddress}
                    </span>
                </div>
            );
        }
        return null;
    };

    const tabsList = (
        <Tabs
            className="gap-3"
            onValueChange={(next) => {
                const picked = TABS.find((each) => each === next);
                if (picked) {
                    setTab(picked);
                }
            }}
            value={tab}
        >
            <TabsList className="bg-app-fill w-full p-1" size="input">
                {TABS.map((each) => (
                    <TabsTrigger
                        className="text-app-muted hover:text-app-ink data-active:text-app-ink flex-1 px-1"
                        key={each}
                        value={each}
                    >
                        {titles[each]}
                    </TabsTrigger>
                ))}
            </TabsList>
            <TabsPanels>
                <TabsContent value="logo">
                    {linkStatus() ?? (
                        <div className="grid grid-cols-2 gap-1">
                            {items.map((item, index) => {
                                const chosen = isChosen(item);
                                return (
                                    <Button
                                        aria-pressed={chosen}
                                        className={cn(
                                            "text-app-ink hover:bg-app-hover rounded-app-sm h-8 min-w-0 justify-start gap-2 px-2 font-normal",
                                            chosen ? "bg-app-hover" : index === current && "bg-app-highlight"
                                        )}
                                        key={"kind" in item ? "none" : item.domain}
                                        onClick={() => pickItem(item)}
                                        onFocus={() => setActive(index)}
                                        onKeyDown={(event) => onItemKeyDown(event, index)}
                                        ref={(node) => {
                                            itemRefs.current[index] = node;
                                        }}
                                        size="sm"
                                        type="button"
                                        variant="ghost"
                                    >
                                        {"kind" in item ? (
                                            <Glyph
                                                className="text-app-muted size-5 flex-none"
                                                icon={CircleXIcon}
                                                size={20}
                                            />
                                        ) : (
                                            <img
                                                alt=""
                                                className="rounded-app-xs size-5 flex-none bg-white object-cover"
                                                loading="lazy"
                                                src={logoUrl(item.domain)}
                                            />
                                        )}
                                        <span className="truncate">{item.label}</span>
                                        {chosen ? (
                                            <Glyph
                                                className="text-app-tint ml-auto flex-none"
                                                icon={Tick02Icon}
                                                size={16}
                                            />
                                        ) : null}
                                    </Button>
                                );
                            })}
                        </div>
                    )}
                </TabsContent>
                <TabsContent value="icon">
                    <div className="grid grid-cols-5 gap-1">
                        {ICONS.map((key) => {
                            const glyph = CATEGORY_ICONS.get(key);
                            return glyph ? (
                                <Button
                                    aria-label={key}
                                    aria-pressed={identity.icon === key}
                                    className={PICK}
                                    key={key}
                                    onClick={() =>
                                        choose({
                                            ...identity,
                                            emoji: null,
                                            icon: key,
                                            imageKey: null,
                                            preview: null,
                                        })
                                    }
                                    size="icon"
                                    type="button"
                                    variant="ghost"
                                >
                                    <Glyph icon={glyph} size={16} />
                                </Button>
                            ) : null;
                        })}
                    </div>
                    <Swatches identity={identity} onChange={choose} />
                </TabsContent>
                <TabsContent value="emoji">
                    <div className="grid grid-cols-7 gap-1">
                        {EMOJI.map((emoji) => (
                            <Button
                                aria-label={emoji}
                                aria-pressed={identity.emoji === emoji}
                                className={PICK}
                                key={emoji}
                                onClick={() =>
                                    choose({
                                        ...identity,
                                        emoji,
                                        icon: null,
                                        imageKey: null,
                                        preview: null,
                                    })
                                }
                                size="icon"
                                type="button"
                                variant="ghost"
                            >
                                {emoji}
                            </Button>
                        ))}
                    </div>
                    <Swatches identity={identity} onChange={choose} />
                </TabsContent>
                <TabsContent className="mt-0" value="photo">
                    <Button
                        className="w-full"
                        onClick={() => fileInput.current?.click()}
                        type="button"
                        variant="outline"
                    >
                        {flows.choosePhoto}
                    </Button>
                    <Input accept="image/*" className="hidden" onChange={onFile} ref={fileInput} type="file" />
                    {failed ? (
                        <p className="text-destructive text-app-label mt-1.5" role="alert">
                            {photoError}
                        </p>
                    ) : null}
                </TabsContent>
            </TabsPanels>
        </Tabs>
    );

    return (
        <div className="flex flex-col gap-3">
            <InputGroup>
                <InputGroupAddon align="inline-start" className="pl-2.5">
                    <Glyph icon={link === null ? Search01Icon : Link01Icon} size={16} />
                </InputGroupAddon>
                <InputGroupInput
                    aria-label={flows.logoSearch.value}
                    autoComplete="off"
                    onChange={(event) => changeQuery(event.target.value)}
                    onKeyDown={onSearchKeyDown}
                    placeholder={flows.logoSearch.value}
                    spellCheck={false}
                    value={query}
                />
                {query === "" ? null : (
                    <InputGroupAddon align="inline-end" className="pr-1.5">
                        <InputGroupButton
                            aria-label={flows.clear.value}
                            onClick={clearQuery}
                            size="icon-xs"
                            type="button"
                            variant="ghost"
                        >
                            <Glyph icon={Cancel01Icon} size={14} />
                        </InputGroupButton>
                    </InputGroupAddon>
                )}
            </InputGroup>
            {tabsList}
            {showHints ? (
                <div className="border-app-rule text-muted-foreground text-app-caption flex items-center gap-3 border-t pt-2.5">
                    <span className="flex items-center gap-1.5">
                        <Kbd>↑ ↓</Kbd>
                        {flows.moveHint}
                    </span>
                    <span className="flex items-center gap-1.5">
                        <Kbd>Enter</Kbd>
                        {flows.selectHint}
                    </span>
                    <span className="flex items-center gap-1.5">
                        <Kbd>Esc</Kbd>
                        {flows.close}
                    </span>
                </div>
            ) : null}
        </div>
    );
}

export function IdentityPicker({
    anchorRef,
    handPicked = false,
    identity,
    initials,
    label,
    onChange,
    photoError,
}: {
    anchorRef?: RefObject<HTMLElement | null>;
    handPicked?: boolean;
    identity: Identity;
    initials: ReactNode;
    label: string;
    onChange: (identity: Identity) => void;
    photoError: string;
}) {
    const { flows } = useIntlayer("dashboard-accounts");
    const phone = useViewport({ below: 40 });
    const [open, setOpen] = useState(false);
    const trigger = useRef<HTMLButtonElement>(null);
    const tab = startTab(identity, handPicked);
    const close = () => {
        setOpen(false);
        trigger.current?.focus();
    };
    const triggerContent = (
        <>
            <IdentityMark identity={identity} initials={initials} />
            <Glyph className="text-app-muted" icon={ArrowDown01Icon} size={12} />
        </>
    );
    const triggerButton = (
        <Button
            aria-label={label}
            className="text-app-muted hover:text-app-ink rounded-app-xs h-8 w-auto gap-0.5 px-1"
            type="button"
            variant="ghost"
        />
    );
    const panel = (
        <PickerPanel
            identity={identity}
            initialTab={tab}
            onChoose={(next) => {
                setOpen(false);
                onChange(next);
            }}
            onClose={close}
            photoError={photoError}
            showHints={!phone}
        />
    );
    if (phone) {
        return (
            <Drawer onOpenChange={setOpen} open={open} showSwipeHandle swipeDirection="down">
                <DrawerTrigger aria-label={label} ref={trigger} render={triggerButton}>
                    {triggerContent}
                </DrawerTrigger>
                <DrawerContent className="app-shell ph-no-capture bg-app-float text-app-ink border-app-rule data-[swipe-direction=down]:rounded-t-app-2xl">
                    <DrawerHeader className="flex flex-row items-center justify-between gap-2 px-4 pt-4 pb-1 text-left">
                        <DrawerTitle className="text-app-title font-semibold">{flows.identityTitle}</DrawerTitle>
                        <DrawerClose
                            render={
                                <Button aria-label={flows.close.value} size="icon-sm" type="button" variant="ghost" />
                            }
                        >
                            <Glyph icon={Cancel01Icon} size={16} />
                        </DrawerClose>
                    </DrawerHeader>
                    <div className="min-h-0 overflow-y-auto px-4 pt-2 pb-4">{panel}</div>
                </DrawerContent>
            </Drawer>
        );
    }
    return (
        <Popover onOpenChange={setOpen} open={open}>
            <PopoverTrigger aria-label={label} ref={trigger} render={triggerButton}>
                {triggerContent}
            </PopoverTrigger>
            <PopoverContent
                align="start"
                anchor={anchorRef ?? trigger}
                className="w-(--anchor-width) max-w-(--available-width) gap-0 p-3 transition-none"
                side="bottom"
                sideOffset={8}
            >
                {panel}
            </PopoverContent>
        </Popover>
    );
}
