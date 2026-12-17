import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import CheckmarkBadge01Icon from "@hugeicons/core-free-icons/CheckmarkBadge01Icon";
import Logout03Icon from "@hugeicons/core-free-icons/Logout03Icon";
import Notification03Icon from "@hugeicons/core-free-icons/Notification03Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import UnfoldMoreIcon from "@hugeicons/core-free-icons/UnfoldMoreIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { chooseTheme, subscribeTheme } from "@outlayr/shared/theme";
import { useQuery } from "@tanstack/react-query";
import { Link, useLocation } from "@tanstack/react-router";
import { Sheet } from "panelui-web/sheet";
import { useRef, useState, useSyncExternalStore } from "react";
import type { ComponentProps, CSSProperties, ReactNode } from "react";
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
    { key: "connections", to: "/settings/connections" },
    { key: "settings", to: "/settings" },
    { key: "exportData", to: "/settings/data" },
    { key: "invite", to: "/settings/invite" },
] as const;

const SHEET_ROW =
    "hover:bg-app-hover focus-visible:bg-app-hover text-app-body text-app-ink flex min-h-11 w-full items-center gap-3 px-4 py-2.5 text-left font-medium outline-none";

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
    return {
        email: profile?.email,
        name: profile?.name || profile?.email || "",
        verified: profile?.emailVerified === true,
    };
}

function VerifiedName({ name, verified }: { name: string; verified: boolean }) {
    return (
        <>
            <span className="truncate">{name}</span>
            {verified ? (
                <HugeiconsIcon
                    className="text-app-tint shrink-0"
                    icon={CheckmarkBadge01Icon}
                    size={14}
                    strokeWidth={1.5}
                />
            ) : null}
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
            {account.darkMode}
            <Switch
                aria-hidden
                checked={dark}
                className="pointer-events-none ms-auto"
                size="sm"
                style={MENU_SWITCH}
                tabIndex={-1}
            />
        </DropdownMenuItem>
    );
}

function NoticesPanel({
    children,
    panel,
    side,
}: {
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
                className="w-98 max-w-[calc(100dvw-1rem)] gap-0 overflow-hidden p-0"
                side={side}
                sideOffset={8}
            >
                <header className="border-app-rule flex h-12 shrink-0 items-center gap-2 border-b px-4">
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

function useActiveLink() {
    const pathname = useLocation({ select: (location) => location.pathname });
    return (key: (typeof LINKS)[number]["key"]) => {
        if (key === "connections") {
            return pathname.startsWith("/settings/connections");
        }
        if (key === "invite") {
            return pathname === "/settings/invite";
        }
        if (key === "exportData") {
            return pathname === "/settings/data";
        }
        return (
            pathname.startsWith("/settings") &&
            !pathname.startsWith("/settings/connections") &&
            !pathname.startsWith("/settings/data") &&
            !pathname.startsWith("/settings/invite")
        );
    };
}

export function UserMenu() {
    const plan = usePlanName();
    const { name, verified } = useIdentity();
    const { account } = useIntlayer("dashboard");
    const { notifications } = useIntlayer("dashboard-shell");
    const { isMobile } = useSidebar();
    const isActive = useActiveLink();
    const card = useRef<HTMLButtonElement>(null);
    const panel = useNoticesOpen();
    const label =
        panel.unread > 0
            ? `${account.label.value}, ${notifications.unread({ count: panel.unread }).value}`
            : account.label.value;
    return (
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
                                <VerifiedName name={name} verified={verified} />
                            </b>
                            <small className="text-sidebar-foreground/60 text-app-caption block min-h-4 truncate leading-4">
                                {plan}
                            </small>
                        </span>
                        <HugeiconsIcon
                            className="text-sidebar-foreground/50 ms-auto size-4! group-data-[collapsible=icon]:hidden"
                            icon={UnfoldMoreIcon}
                            strokeWidth={1.6}
                        />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                        align="end"
                        className="w-64"
                        side={isMobile ? "top" : "right"}
                        sideOffset={isMobile ? 6 : 25}
                    >
                        <DropdownMenuGroup>
                            <DropdownMenuLabel className="text-app-ink flex items-center gap-1.5 px-2 py-2">
                                <b className="text-app-body flex min-w-0 items-center gap-1.5 font-semibold">
                                    <VerifiedName name={name} verified={verified} />
                                </b>
                            </DropdownMenuLabel>
                            {plan ? (
                                <DropdownMenuLabel className="text-app-muted text-app-label px-2 pt-0 pb-1.5 font-normal">
                                    {plan}
                                </DropdownMenuLabel>
                            ) : null}
                        </DropdownMenuGroup>
                        <DropdownMenuSeparator />
                        <DropdownMenuGroup>
                            {LINKS.map((link) => {
                                const active = isActive(link.key);
                                const props =
                                    link.key === "exportData"
                                        ? {
                                              render: <Link search={{ tab: "export" }} to={link.to} />,
                                          }
                                        : { render: <Link to={link.to} /> };
                                return (
                                    <DropdownMenuItem
                                        aria-current={active ? "page" : undefined}
                                        key={link.key}
                                        {...props}
                                    >
                                        <span className="min-w-0 flex-1">{account[link.key]}</span>
                                        {active ? (
                                            <HugeiconsIcon
                                                className="text-app-muted ms-auto shrink-0"
                                                icon={Tick02Icon}
                                                size={15}
                                                strokeWidth={1.8}
                                            />
                                        ) : null}
                                    </DropdownMenuItem>
                                );
                            })}
                            <DarkModeItem />
                        </DropdownMenuGroup>
                        <DropdownMenuSeparator />
                        <DropdownMenuGroup>
                            <DropdownMenuItem onClick={signOut}>{account.signOut}</DropdownMenuItem>
                        </DropdownMenuGroup>
                        <DropdownMenuSeparator />
                        <DropdownMenuGroup>
                            <DropdownMenuItem render={<SiteLink to="/terms" />}>{account.terms}</DropdownMenuItem>
                        </DropdownMenuGroup>
                    </DropdownMenuContent>
                </DropdownMenu>
            </SidebarMenuItem>
        </SidebarMenu>
    );
}

function AccountSheetLink({
    children,
    onNavigate,
    to,
    tab,
}: {
    children: ReactNode;
    onNavigate: () => void;
    tab?: "export";
    to: "/settings" | "/settings/connections" | "/settings/data" | "/settings/invite";
}) {
    return tab ? (
        <Link className={SHEET_ROW} onClick={onNavigate} search={{ tab }} to={to}>
            <span className="min-w-0 flex-1">{children}</span>
            <HugeiconsIcon className="text-app-muted shrink-0" icon={ArrowRight01Icon} size={16} strokeWidth={1.8} />
        </Link>
    ) : (
        <Link className={SHEET_ROW} onClick={onNavigate} to={to}>
            <span className="min-w-0 flex-1">{children}</span>
            <HugeiconsIcon className="text-app-muted shrink-0" icon={ArrowRight01Icon} size={16} strokeWidth={1.8} />
        </Link>
    );
}

export function AccountSheet() {
    const plan = usePlanName();
    const wide = useWide();
    const { name, verified } = useIdentity();
    const { account } = useIntlayer("dashboard");
    const dark = useDark();
    const [open, setOpen] = useState(false);
    const close = () => setOpen(false);
    return (
        <Sheet onOpenChange={setOpen} open={open} side={wide ? "right" : "bottom"}>
            <Sheet.Trigger
                aria-label={account.label.value}
                className="mx-[5px] flex size-11 items-center justify-center rounded-full"
            >
                <CardAvatar name={name} size={32} />
            </Sheet.Trigger>
            <SheetContent>
                <Sheet.Header className="border-app-rule border-b px-4 pt-4 pb-3">
                    <Sheet.Title className="text-app-heading flex items-center gap-1.5 font-semibold">
                        <VerifiedName name={name} verified={verified} />
                    </Sheet.Title>
                </Sheet.Header>
                <Sheet.Body className="divide-app-rule flex flex-1 flex-col divide-y px-0 py-0">
                    {plan ? <div className="text-app-muted text-app-label px-4 py-3 font-medium">{plan}</div> : null}
                    <nav className="divide-app-rule flex flex-col divide-y">
                        {LINKS.map((link) => (
                            <AccountSheetLink
                                key={link.key}
                                onNavigate={close}
                                tab={link.key === "exportData" ? "export" : undefined}
                                to={link.to}
                            >
                                {account[link.key]}
                            </AccountSheetLink>
                        ))}
                    </nav>
                    <div className={`${SHEET_ROW} justify-between gap-3`}>
                        <span>{account.darkMode}</span>
                        <Switch
                            aria-label={account.darkMode.value}
                            checked={dark}
                            onCheckedChange={(next) => chooseTheme(next ? "dark" : "light")}
                        />
                    </div>
                    <button className={SHEET_ROW} onClick={signOut} type="button">
                        <span className="min-w-0 flex-1">{account.signOut}</span>
                        <HugeiconsIcon
                            className="text-app-muted shrink-0"
                            icon={Logout03Icon}
                            size={16}
                            strokeWidth={1.8}
                        />
                    </button>
                </Sheet.Body>
                <Sheet.Footer className="border-app-rule text-app-muted text-app-label mt-auto flex justify-end border-t px-4 py-3">
                    <SiteLink onClick={close} to="/terms">
                        {account.terms}
                    </SiteLink>
                </Sheet.Footer>
            </SheetContent>
        </Sheet>
    );
}
