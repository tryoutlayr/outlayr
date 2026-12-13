import { Popover } from "@base-ui/react/popover";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import CheckmarkBadge01Icon from "@hugeicons/core-free-icons/CheckmarkBadge01Icon";
import Download04Icon from "@hugeicons/core-free-icons/Download04Icon";
import Logout03Icon from "@hugeicons/core-free-icons/Logout03Icon";
import Moon02Icon from "@hugeicons/core-free-icons/Moon02Icon";
import Notification03Icon from "@hugeicons/core-free-icons/Notification03Icon";
import Plug01Icon from "@hugeicons/core-free-icons/Plug01Icon";
import Settings02Icon from "@hugeicons/core-free-icons/Settings02Icon";
import UserAdd01Icon from "@hugeicons/core-free-icons/UserAdd01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { chooseTheme, subscribeTheme } from "@outlayr/shared/theme";
import { Link } from "@tanstack/react-router";
import { Avatar } from "panelui-web/avatar";
import { Button } from "panelui-web/button";
import { Menu } from "panelui-web/menu";
import { Sheet } from "panelui-web/sheet";
import { Fragment, useRef, useState, useSyncExternalStore } from "react";
import type { ComponentProps, CSSProperties, ReactNode, RefObject } from "react";
import { useIntlayer } from "react-intlayer";
import * as Skullet from "skullet";

import { useWide } from "@/components/dashboard/insights/use-wide";
import { SiteLink } from "@/components/site-link";
import { IconButton } from "@/components/ui/icon-button";
import { MenuContent } from "@/components/ui/menu-content";
import { PopoverContent } from "@/components/ui/popover";
import { SheetContent } from "@/components/ui/sheet-content";
import { useSidebar } from "@/components/ui/sidebar";
import { Switch } from "@/components/ui/switch";
import { useProfile } from "@/lib/account-state";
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

type AvatarStyle = CSSProperties & { "--avatar-color": string; "--avatar-size": string };
type SwitchVars = CSSProperties & { "--switch-h": string; "--switch-w": string };

const MENU_SWITCH: SwitchVars = { "--switch-h": "16px", "--switch-w": "28px" };

const avatarStyle = (size: number): AvatarStyle => ({
    "--avatar-color": "var(--color-app-tint)",
    "--avatar-size": `${size}px`,
});

const LINKS = [
    { icon: Plug01Icon, key: "connections", to: "/settings/connections" },
    { icon: Settings02Icon, key: "settings", to: "/settings" },
    { icon: Download04Icon, key: "exportData", to: "/settings/data" },
    { icon: UserAdd01Icon, key: "invite", to: "/settings/invite" },
] as const;

const SHEET_ROW =
    "hover:bg-app-hover flex h-11 w-full items-center gap-3 rounded-lg px-2 text-left text-sm [&_svg]:size-5";

const AVATAR_INITIALS =
    "flex-none [&_[data-slot=avatar-face]>span]:bg-[color-mix(in_oklab,var(--avatar-color)_24%,var(--color-app-group))] [&_[data-slot=avatar-face]>span]:text-[color-mix(in_oklab,var(--avatar-color),var(--foreground)_40%)] [&_[data-slot=avatar-face]>span]:text-xs [&_[data-slot=avatar-face]>span]:tracking-normal [&_[data-slot=avatar-face]]:after:hidden";

const isDark = () => document.documentElement.dataset.theme === "dark";

const useDark = () => useSyncExternalStore(subscribeTheme, isDark, () => false);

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
            <Avatar className={AVATAR_INITIALS} name={name} style={avatarStyle(size)} />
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
        <Menu.Item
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
        </Menu.Item>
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
        <Popover.Root onOpenChange={(next) => (next ? panel.open() : panel.close())} open={panel.opened !== null}>
            {children}
            <PopoverContent
                align="end"
                anchor={anchor}
                className="w-98 max-w-[calc(100dvw-1rem)] overflow-hidden"
                finalFocus={anchor}
                side={side}
                sideOffset={8}
            >
                <header className="h-app-header flex shrink-0 items-center gap-2 px-4">
                    <Popover.Title className="text-app-title font-semibold">{notifications.title}</Popover.Title>
                    <UnreadChip count={panel.opened?.unread ?? 0} />
                    <NoticesSettingsLink onNavigate={panel.close} />
                </header>
                <div className="min-h-0 flex-1 overflow-y-auto">
                    <NoticeList onNavigate={panel.close} seenAt={panel.opened?.seenAt ?? null} />
                </div>
            </PopoverContent>
        </Popover.Root>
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
            <Popover.Trigger aria-label={label} render={<Button className="relative" size="icon" variant="ghost" />}>
                <HugeiconsIcon className="size-4.75" icon={Notification03Icon} strokeWidth={1.6} />
                {panel.unread > 0 ? (
                    <span aria-hidden="true" className="bg-app-tint absolute end-1.5 top-1.5 size-1.5 rounded-full" />
                ) : null}
            </Popover.Trigger>
        </NoticesPanel>
    );
}

export function UserMenu({ collapsed }: { collapsed: boolean }) {
    const { name } = useIdentity();
    const { account } = useIntlayer("dashboard");
    const { notifications } = useIntlayer("dashboard-shell");
    const { mobile } = useSidebar();
    const card = useRef<HTMLButtonElement>(null);
    const panel = useNoticesOpen();
    const label =
        panel.unread > 0
            ? `${account.label.value}, ${notifications.unread({ count: panel.unread }).value}`
            : account.label.value;
    return (
        <>
            <Menu>
                <Menu.Trigger
                    aria-label={label}
                    ref={card}
                    className={`border-app-rule hover:bg-app-hover data-[popup-open]:bg-app-hover mt-3 flex h-18 shrink-0 items-center gap-2.5 border-t text-left ${collapsed ? "justify-center px-1" : "px-2"}`}
                >
                    <CardAvatar name={name} size={32} />
                    {collapsed ? null : (
                        <>
                            <span className="min-w-0 flex-1">
                                <b className="text-app-label flex min-h-[18px] items-center gap-1.5 font-[550]">
                                    <VerifiedName name={name} />
                                </b>
                                <small className="text-muted-foreground text-app-caption block min-h-4 truncate leading-4">
                                    {account.accountSettings}
                                </small>
                            </span>
                            <HugeiconsIcon
                                className="text-muted-foreground ml-auto shrink-0"
                                icon={ArrowRight01Icon}
                                size={17}
                                strokeWidth={1.6}
                            />
                        </>
                    )}
                </Menu.Trigger>
                <MenuContent align="end" className="w-72" side={mobile ? "top" : "right"} sideOffset={mobile ? 6 : 25}>
                    <Menu.Item onClick={panel.open}>
                        <HugeiconsIcon icon={Notification03Icon} strokeWidth={2} />
                        {notifications.title}
                        <span className="ml-auto">
                            <UnreadChip count={panel.unread} />
                        </span>
                    </Menu.Item>
                    <Menu.Separator />
                    <DarkModeItem />
                    {LINKS.map((link) => (
                        <Fragment key={link.key}>
                            {link.key === "connections" || link.key === "invite" ? <Menu.Separator /> : null}
                            <Menu.Item render={<Link to={link.to} />}>
                                <HugeiconsIcon icon={link.icon} strokeWidth={2} />
                                {account[link.key]}
                            </Menu.Item>
                        </Fragment>
                    ))}
                    <Menu.Item onClick={signOut}>
                        <HugeiconsIcon icon={Logout03Icon} strokeWidth={2} />
                        {account.signOut}
                    </Menu.Item>
                    <div className="text-app-label text-app-muted px-2 pt-1.5 pb-1">
                        {account.plan} · <SiteLink to="/terms">{account.terms}</SiteLink>
                    </div>
                </MenuContent>
            </Menu>
            <NoticesPanel anchor={card} panel={panel} side={mobile ? "top" : "right"} />
        </>
    );
}

export function AccountSheet() {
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
                            <Avatar className={AVATAR_INITIALS} name={name} style={avatarStyle(40)} />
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
                                {account.plan} · <SiteLink to="/terms">{account.terms}</SiteLink>
                            </span>
                        </Sheet.Footer>
                    </>
                ) : null}
            </SheetContent>
        </Sheet>
    );
}
