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
import { useRef, useState, useSyncExternalStore } from "react";
import type { ComponentProps, CSSProperties, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";
import * as Skullet from "skullet";

import { useWide } from "@/components/dashboard/insights/use-wide";
import { SiteLink } from "@/components/site-link";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import {
    Sheet,
    SheetBody,
    SheetContent,
    SheetFooter,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
} from "@/components/ui/sheet";
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar";
import { Switch } from "@/components/ui/switch";
import { limitsQuery, useProfile } from "@/lib/account-state";
import { authClient } from "@/lib/auth-client";
import { followSession } from "@/lib/launch-analytics";
import { leaveSession } from "@/lib/leave-session";
import { switchProfileCookie } from "@/lib/profile-cookie";
import { announceSessionChange } from "@/lib/session";
import { forgetLedger } from "@/lib/unsent";

import { NoticeList, NoticesSettingsLink, UnreadChip, UnreadDot, useNotices } from "./notifications";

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
    "hover:bg-app-hover focus-visible:-outline-offset-2 text-app-body text-app-ink flex min-h-11 w-full items-center gap-3 px-4 py-2.5 text-left font-medium";

const isDark = () => document.documentElement.dataset.theme === "dark";

const useDark = () => useSyncExternalStore(subscribeTheme, isDark, () => false);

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

function CardAvatar({ name }: { name: string }) {
    const unread = useNotices().feed?.unread ?? 0;
    return (
        <span className="relative flex-none">
            <Avatar aria-hidden="true" name={name} tone="count" />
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
        <DropdownMenuCheckboxItem
            checked={dark}
            onCheckedChange={(next) => chooseTheme(next ? "dark" : "light")}
            value="dark"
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
        </DropdownMenuCheckboxItem>
    );
}

function NoticesPanel({
    children,
    panel,
    side,
    sideOffset = 8,
}: {
    children?: ReactNode;
    panel: ReturnType<typeof useNoticesOpen>;
    sideOffset?: number;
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
                sideOffset={sideOffset}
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

export function NotificationsBell({ sideOffset }: { sideOffset?: number }) {
    const { notifications } = useIntlayer("dashboard-shell");
    const panel = useNoticesOpen();
    const label =
        panel.unread > 0
            ? `${notifications.title.value}, ${notifications.unread({ count: panel.unread }).value}`
            : notifications.title.value;
    return (
        <NoticesPanel panel={panel} side="bottom" sideOffset={sideOffset}>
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

function AccountMenuContent({
    side,
    sideOffset,
}: Pick<ComponentProps<typeof DropdownMenuContent>, "side" | "sideOffset">) {
    const plan = usePlanName();
    const { name, verified } = useIdentity();
    const { account } = useIntlayer("dashboard");
    const isActive = useActiveLink();
    return (
        <DropdownMenuContent align="end" className="w-64" side={side} sideOffset={sideOffset}>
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
                        <DropdownMenuItem aria-current={active ? "page" : undefined} key={link.key} {...props}>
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
    );
}

/** The bar's way into the account. The bell beside it already says what is unread, so the avatar does not. */
export function AccountButton({ sideOffset }: { sideOffset: number }) {
    const { name } = useIdentity();
    const { account } = useIntlayer("dashboard");
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                aria-label={account.label.value}
                render={<Button className="h-10 shrink-0 gap-1.5 px-1" type="button" variant="ghost" />}
            >
                <Avatar aria-hidden="true" name={name} tone="count" />
                <HugeiconsIcon
                    className="text-app-muted size-3.5 max-xl:hidden"
                    icon={UnfoldMoreIcon}
                    strokeWidth={1.6}
                />
            </DropdownMenuTrigger>
            <AccountMenuContent side="bottom" sideOffset={sideOffset} />
        </DropdownMenu>
    );
}

export function UserMenu() {
    const plan = usePlanName();
    const { name, verified } = useIdentity();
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
        <SidebarMenu>
            <SidebarMenuItem>
                <DropdownMenu>
                    <DropdownMenuTrigger
                        aria-label={label}
                        ref={card}
                        render={
                            <SidebarMenuButton
                                className="data-open:bg-sidebar-accent data-open:text-sidebar-accent-foreground gap-2.5 px-1.5"
                                size="lg"
                            />
                        }
                    >
                        <CardAvatar name={name} />
                        <span className="grid min-w-0 flex-1 leading-tight">
                            <b className="text-sidebar-foreground text-app-label flex min-h-[18px] items-center gap-1.5 font-[550]">
                                <VerifiedName name={name} verified={verified} />
                            </b>
                            <small className="text-sidebar-foreground/60 text-app-caption block min-h-4 truncate leading-4">
                                {plan}
                            </small>
                        </span>
                        <HugeiconsIcon
                            className="text-sidebar-foreground/50 ms-auto size-4!"
                            icon={UnfoldMoreIcon}
                            strokeWidth={1.6}
                        />
                    </DropdownMenuTrigger>
                    <AccountMenuContent side={isMobile ? "top" : "right"} sideOffset={isMobile ? 6 : 25} />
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
            <SheetTrigger
                aria-label={account.label.value}
                className="mx-[5px] flex size-11 items-center justify-center rounded-full"
            >
                <CardAvatar name={name} />
            </SheetTrigger>
            <SheetContent>
                <SheetHeader className="border-app-rule border-b px-4 pt-4 pb-3">
                    <SheetTitle className="text-app-heading flex items-center gap-1.5 font-semibold">
                        <VerifiedName name={name} verified={verified} />
                    </SheetTitle>
                </SheetHeader>
                <SheetBody className="divide-app-rule flex flex-1 flex-col divide-y px-0 py-0">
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
                </SheetBody>
                <SheetFooter className="border-app-rule text-app-muted text-app-label mt-auto flex justify-end border-t px-4 py-3">
                    <SiteLink onClick={close} to="/terms">
                        {account.terms}
                    </SiteLink>
                </SheetFooter>
            </SheetContent>
        </Sheet>
    );
}
