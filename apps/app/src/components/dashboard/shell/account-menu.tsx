import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import CheckmarkBadge01Icon from "@hugeicons/core-free-icons/CheckmarkBadge01Icon";
import Download04Icon from "@hugeicons/core-free-icons/Download04Icon";
import Logout03Icon from "@hugeicons/core-free-icons/Logout03Icon";
import Moon02Icon from "@hugeicons/core-free-icons/Moon02Icon";
import Notification03Icon from "@hugeicons/core-free-icons/Notification03Icon";
import Plug01Icon from "@hugeicons/core-free-icons/Plug01Icon";
import Settings02Icon from "@hugeicons/core-free-icons/Settings02Icon";
import UnfoldMoreIcon from "@hugeicons/core-free-icons/UnfoldMoreIcon";
import UserAdd01Icon from "@hugeicons/core-free-icons/UserAdd01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { chooseTheme, subscribeTheme } from "@outlayr/shared/theme";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Sheet } from "panelui-web/sheet";
import { Fragment, useRef, useState, useSyncExternalStore } from "react";
import type { ComponentProps, CSSProperties, ReactNode, RefObject } from "react";
import { useIntlayer } from "react-intlayer";
import * as Skullet from "skullet";

import { useWide } from "@/components/dashboard/insights/use-wide";
import { SiteLink } from "@/components/site-link";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { IconButton } from "@/components/ui/icon-button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { SheetContent } from "@/components/ui/sheet-content";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";
import { Switch } from "@/components/ui/switch";
import { limitsQuery, useProfile } from "@/lib/account-state";
import { authClient } from "@/lib/auth-client";
import { followSession } from "@/lib/launch-analytics";
import { switchProfileCookie } from "@/lib/profile-cookie";
import { announceSessionChange } from "@/lib/session";
import { forgetLedger } from "@/lib/unsent";

import { NoticeList, NoticesSettingsLink, UnreadChip, UnreadDot, useNotices } from "./notifications";
import { leaveSession } from "./status";

export async function signOut() {
    leaveSession();
    Skullet.forgetShapes();
    await authClient.signOut();
    followSession(undefined);
    announceSessionChange();
    await forgetLedger();
    await switchProfileCookie({ data: { profileId: null } }).catch(() => undefined);
    window.location.assign("/login");
}

type SwitchVars = CSSProperties & { "--switch-h": string; "--switch-w": string };

const MENU_SWITCH: SwitchVars = { "--switch-h": "16px", "--switch-w": "28px" };

const LINKS = [
    { icon: Plug01Icon, key: "connections", to: "/settings/connections" },
    { icon: Settings02Icon, key: "settings", to: "/settings" },
    { icon: Download04Icon, key: "exportData", to: "/settings/data" },
    { icon: UserAdd01Icon, key: "invite", to: "/settings/invite" },
] as const;

const MENU_GROUPS = [
    { key: "data", links: LINKS.slice(0, 3) },
    { key: "invite", links: LINKS.slice(3) },
] as const;

const SHEET_ROW =
    "hover:bg-app-hover flex h-11 w-full items-center gap-3 rounded-lg px-2 text-left text-sm [&_svg]:size-5";

const isDark = () => document.documentElement.dataset.theme === "dark";

const useDark = () => useSyncExternalStore(subscribeTheme, isDark, () => false);

function initialsOf(name: string) {
    const words = name.trim().split(/\s+/u).filter(Boolean);
    const first = [...(words[0] ?? "")][0] ?? "";
    const lastWord = words.at(-1) ?? "";
    const last = words.length > 1 ? ([...lastWord][0] ?? "") : "";
    return (first + last).toLocaleUpperCase();
}

function useIdentity() {
    const profile = useProfile();
    return { email: profile?.email, name: profile?.name || profile?.email || "" };
}

function VerifiedName({ name }: { name: string }) {
    return (
        <>
            <span className="truncate">{name}</span>
            <HugeiconsIcon className="text-app-tint shrink-0" icon={CheckmarkBadge01Icon} size={14} strokeWidth={1.5} />
        </>
    );
}

function CardAvatar({ name, size }: { name: string; size: number }) {
    const unread = useNotices().feed?.unread ?? 0;
    return (
        <span className="relative flex-none">
            <Avatar className={size >= 40 ? "size-10" : "size-8"}>
                <AvatarFallback className="bg-app-count text-app-on-count font-app-sans text-app-caption font-medium">
                    {initialsOf(name)}
                </AvatarFallback>
            </Avatar>
            {unread > 0 ? <UnreadDot /> : null}
        </span>
    );
}

interface Seen {
    seenAt: number | null;
    unread: number;
}

/**
 * Opening the panel moves the read mark, so it keeps the mark it opened with to show what was new.
 * Opened before the full ledger lands, it shows the live mark and moves it on close instead.
 */
function useNoticesOpen() {
    const { feed, markSeen } = useNotices();
    const [opened, setOpened] = useState<Seen | "early" | null>(null);
    const live: Seen = { seenAt: feed?.seenAt ?? null, unread: feed?.unread ?? 0 };
    return {
        close: () => {
            if (opened === "early") {
                markSeen();
            }
            setOpened(null);
        },
        open: () => {
            if (feed === null) {
                setOpened("early");
                return;
            }
            setOpened(live);
            markSeen();
        },
        opened: opened === "early" ? live : opened,
        unread: live.unread,
    };
}

function DarkModeItem() {
    const { account } = useIntlayer("dashboard");
    const dark = useDark();
    return (
        <DropdownMenuItem
            aria-checked={dark}
            closeOnClick={false}
            onClick={() => chooseTheme(dark ? "light" : "dark")}
            role="menuitemcheckbox"
        >
            <HugeiconsIcon icon={Moon02Icon} strokeWidth={2} />
            {account.darkMode}
            <Switch
                aria-hidden
                checked={dark}
                className="pointer-events-none ml-auto"
                size="sm"
                style={MENU_SWITCH}
                tabIndex={-1}
            />
        </DropdownMenuItem>
    );
}

function NoticesPanel({
    anchor,
    children,
    panel,
    side,
}: {
    anchor?: RefObject<HTMLButtonElement | null>;
    children?: ReactNode;
    panel: ReturnType<typeof useNoticesOpen>;
    side: ComponentProps<typeof PopoverContent>["side"];
}) {
    const { notifications } = useIntlayer("dashboard-shell");
    return (
        <Popover onOpenChange={(next) => (next ? panel.open() : panel.close())} open={panel.opened !== null}>
            {children}
            <PopoverContent
                align="end"
                anchor={anchor}
                className="w-98 max-w-[calc(100dvw-1rem)] gap-0 overflow-hidden p-0"
                finalFocus={anchor}
                side={side}
                sideOffset={8}
            >
                <header className="h-app-header flex shrink-0 items-center gap-2 px-4">
                    <PopoverTitle className="text-app-title font-semibold">{notifications.title}</PopoverTitle>
                    <UnreadChip count={panel.opened?.unread ?? 0} />
                    <NoticesSettingsLink onNavigate={panel.close} />
                </header>
                <div className="min-h-0 flex-1 overflow-y-auto">
                    <NoticeList onNavigate={panel.close} seenAt={panel.opened?.seenAt ?? null} />
                </div>
            </PopoverContent>
        </Popover>
    );
}

export function NotificationsBell() {
    const { notifications } = useIntlayer("dashboard-shell");
    const panel = useNoticesOpen();
    const label =
        panel.unread > 0
            ? `${notifications.title.value}, ${notifications.unread({ count: panel.unread }).value}`
            : notifications.title.value;
    return (
        <NoticesPanel panel={panel} side="bottom">
            <PopoverTrigger
                aria-label={label}
                render={
                    <Button
                        className="text-muted-foreground hover:text-app-ink relative"
                        size="icon"
                        variant="ghost"
                        type="button"
                    />
                }
            >
                <HugeiconsIcon className="size-4.75" icon={Notification03Icon} strokeWidth={1.6} />
                {panel.unread > 0 ? (
                    <span aria-hidden="true" className="bg-app-tint absolute end-1.5 top-1.5 size-1.5 rounded-full" />
                ) : null}
            </PopoverTrigger>
        </NoticesPanel>
    );
}

/** Pending reads as no label rather than guessing a plan. */
function usePlanName() {
    const { account } = useIntlayer("dashboard");
    const pro = useQuery(limitsQuery).data?.pro;
    if (pro === undefined) {
        return null;
    }
    return pro ? account.plan : account.freePlan;
}

export function UserMenu() {
    const plan = usePlanName();
    const { email, name } = useIdentity();
    const { account } = useIntlayer("dashboard");
    const { notifications } = useIntlayer("dashboard-shell");
    const { isMobile } = useSidebar();
    const card = useRef<HTMLButtonElement>(null);
    const panel = useNoticesOpen();
    const label =
        panel.unread > 0
            ? `${account.label.value}, ${notifications.unread({ count: panel.unread }).value}`
            : account.label.value;
    return (
        <>
            <SidebarMenu>
                <SidebarMenuItem>
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            aria-label={label}
                            ref={card}
                            render={
                                <SidebarMenuButton
                                    className="data-popup-open:bg-sidebar-accent data-popup-open:text-sidebar-accent-foreground gap-2.5 px-1.5"
                                    size="lg"
                                />
                            }
                        >
                            <CardAvatar name={name} size={32} />
                            <span className="grid min-w-0 flex-1 leading-tight group-data-[collapsible=icon]:hidden">
                                <b className="text-sidebar-foreground text-app-label flex min-h-[18px] items-center gap-1.5 font-[550]">
                                    <VerifiedName name={name} />
                                </b>
                                <small className="text-sidebar-foreground/60 text-app-caption block min-h-4 truncate leading-4">
                                    {plan}
                                </small>
                            </span>
                            {/* Stays mounted when folded: the menu button hides its last span,
                                which would otherwise be the avatar. */}
                            <HugeiconsIcon
                                className="text-sidebar-foreground/50 ms-auto size-4! group-data-[collapsible=icon]:hidden"
                                icon={UnfoldMoreIcon}
                                strokeWidth={1.6}
                            />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                            align="end"
                            className="w-72"
                            side={isMobile ? "top" : "right"}
                            sideOffset={isMobile ? 6 : 25}
                        >
                            <DropdownMenuGroup>
                                <DropdownMenuLabel className="flex items-center gap-2.5 px-1.5 py-1.5 font-normal">
                                    <CardAvatar name={name} size={32} />
                                    <span className="grid min-w-0 flex-1 leading-tight">
                                        <b className="text-app-ink text-app-label flex items-center gap-1.5 font-[550]">
                                            <VerifiedName name={name} />
                                        </b>
                                        <small className="text-app-muted text-app-caption truncate">{email}</small>
                                    </span>
                                </DropdownMenuLabel>
                            </DropdownMenuGroup>
                            <DropdownMenuSeparator />
                            <DropdownMenuGroup>
                                <DropdownMenuItem onClick={panel.open}>
                                    <HugeiconsIcon icon={Notification03Icon} strokeWidth={2} />
                                    {notifications.title}
                                    <span className="ml-auto">
                                        <UnreadChip count={panel.unread} />
                                    </span>
                                </DropdownMenuItem>
                                <DarkModeItem />
                            </DropdownMenuGroup>
                            {MENU_GROUPS.map((group) => (
                                <Fragment key={group.key}>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuGroup>
                                        {group.links.map((link) => (
                                            <DropdownMenuItem key={link.key} render={<Link to={link.to} />}>
                                                <HugeiconsIcon icon={link.icon} strokeWidth={2} />
                                                {account[link.key]}
                                            </DropdownMenuItem>
                                        ))}
                                    </DropdownMenuGroup>
                                </Fragment>
                            ))}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onClick={signOut}>
                                <HugeiconsIcon icon={Logout03Icon} strokeWidth={2} />
                                {account.signOut}
                            </DropdownMenuItem>
                            <div className="text-app-label text-app-muted px-2 pt-1.5 pb-1">
                                {plan ? <>{plan} · </> : null}
                                <SiteLink to="/terms">{account.terms}</SiteLink>
                            </div>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </SidebarMenuItem>
            </SidebarMenu>
            <NoticesPanel anchor={card} panel={panel} side={isMobile ? "top" : "right"} />
        </>
    );
}

export function AccountSheet() {
    const plan = usePlanName();
    const wide = useWide();
    const { email, name } = useIdentity();
    const { account } = useIntlayer("dashboard");
    const { notifications } = useIntlayer("dashboard-shell");
    const dark = useDark();
    const [open, setOpen] = useState(false);
    const panel = useNoticesOpen();
    const close = () => {
        setOpen(false);
        panel.close();
    };
    return (
        <Sheet onOpenChange={(next) => (next ? setOpen(true) : close())} open={open} side={wide ? "top" : "bottom"}>
            <Sheet.Trigger
                aria-label={account.label.value}
                className="mx-[5px] flex size-11 items-center justify-center rounded-full"
            >
                <CardAvatar name={name} size={32} />
            </Sheet.Trigger>
            <SheetContent>
                {panel.opened === null ? null : (
                    <>
                        <Sheet.Header className="flex-row items-center gap-2">
                            <IconButton
                                icon={ArrowLeft01Icon}
                                label={notifications.back.value}
                                onClick={panel.close}
                                size="sm"
                            />
                            <Sheet.Title className="text-app-title font-semibold">{notifications.title}</Sheet.Title>
                            <UnreadChip count={panel.opened.unread} />
                            <NoticesSettingsLink onNavigate={close} />
                        </Sheet.Header>
                        <Sheet.Body className="px-0">
                            <NoticeList onNavigate={close} seenAt={panel.opened.seenAt} />
                        </Sheet.Body>
                    </>
                )}
                {panel.opened === null ? (
                    <>
                        <Sheet.Header className="flex-row items-center gap-3">
                            <CardAvatar name={name} size={40} />
                            <span className="min-w-0">
                                <Sheet.Title className="text-app-title flex items-center gap-1.5">
                                    <VerifiedName name={name} />
                                </Sheet.Title>
                                <Sheet.Description className="truncate">{email}</Sheet.Description>
                            </span>
                        </Sheet.Header>
                        <Sheet.Body className="divide-border flex flex-col divide-y px-4 [&>*]:py-1.5">
                            <label className={SHEET_ROW}>
                                <HugeiconsIcon icon={Moon02Icon} strokeWidth={2} />
                                {account.darkMode}
                                <Switch
                                    checked={dark}
                                    className="ml-auto"
                                    onCheckedChange={() => chooseTheme(dark ? "light" : "dark")}
                                />
                            </label>
                            <button className={SHEET_ROW} onClick={panel.open} type="button">
                                <HugeiconsIcon icon={Notification03Icon} strokeWidth={2} />
                                {notifications.title}
                                <span className="ml-auto">
                                    <UnreadChip count={panel.unread} />
                                </span>
                            </button>
                            <nav className="flex flex-col">
                                {LINKS.map((link) => (
                                    <Link
                                        className={SHEET_ROW}
                                        key={link.key}
                                        onClick={() => setOpen(false)}
                                        to={link.to}
                                    >
                                        <HugeiconsIcon icon={link.icon} strokeWidth={2} />
                                        {account[link.key]}
                                    </Link>
                                ))}
                            </nav>
                            <button className={SHEET_ROW} onClick={signOut} type="button">
                                <HugeiconsIcon icon={Logout03Icon} strokeWidth={2} />
                                {account.signOut}
                            </button>
                        </Sheet.Body>
                        <Sheet.Footer className="text-muted-foreground text-app-label">
                            <span>
                                {plan ? <>{plan} · </> : null}
                                <SiteLink to="/terms">{account.terms}</SiteLink>
                            </span>
                        </Sheet.Footer>
                    </>
                ) : null}
            </SheetContent>
        </Sheet>
    );
}
