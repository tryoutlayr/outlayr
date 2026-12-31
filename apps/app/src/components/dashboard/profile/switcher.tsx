import Home01Icon from "@hugeicons/core-free-icons/Home01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import UnfoldMoreIcon from "@hugeicons/core-free-icons/UnfoldMoreIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import { useMatch, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactElement } from "react";
import { useIntlayer } from "react-intlayer";

import { useDraftGuard } from "@/components/dashboard/settings/draft-guard";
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
import { toast } from "@/components/ui/toast";
import { useFreePlan } from "@/lib/account-state";
import { openPaywall } from "@/lib/paywall-trigger";
import { activeProfileOf, profilesOf, profilesQuery } from "@/lib/profile-registry";
import { joinedProfileOf, useJoinedProfiles } from "@/lib/profile-sharing";
import { switchToProfile } from "@/lib/profile-switch";

import { ProfileEditor } from "./editor";

/** `render` swaps the default ghost button, as the sidebar does with its own menu button. */
export function ProfileSwitcher({
    align = "start",
    render,
    sideOffset = 6,
}: {
    /** The side its button sits on. The menu only slides along a window edge, it never swaps sides by itself. */
    align?: "end" | "start";
    render?: ReactElement;
    sideOffset?: number;
}) {
    const copy = useIntlayer("profiles");
    const shareCopy = useIntlayer("profile-sharing");
    const loaded = useMatch({ from: "/_account/_app", select: (match) => match.loaderData, shouldThrow: false });
    const registry = useQuery(profilesQuery);
    const free = useFreePlan();
    const navigate = useNavigate();
    const draft = useDraftGuard();
    const joinedProfiles = useJoinedProfiles();
    const [creating, setCreating] = useState(false);
    // Derived after the last hook: a value built across a hook call gets no cache slot.
    const profileId = loaded?.profileId ?? null;
    const profiles = profilesOf(registry.data);
    const active = activeProfileOf(profiles, profileId);
    const joined = joinedProfileOf(joinedProfiles, profileId);
    const name = active?.name ?? joined?.look.name ?? copy.personal.value;

    const switchTo = async (next: string | null) => {
        if (next === profileId) {
            return;
        }
        // Shared profiles ride on their owner's plan; an own profile is Pro only.
        if (next !== null && profiles.some((profile) => profile.id === next) && free) {
            openPaywall("profiles");
            return;
        }
        try {
            await switchToProfile(next);
        } catch {
            toast.error(copy.switchFailed.value);
        }
    };

    const requestSwitch = (next: string | null) => {
        draft.guard(() => {
            void switchTo(next);
        });
    };

    const newProfile = () => {
        if (free) {
            openPaywall("profiles");
            return;
        }
        draft.guard(() => setCreating(true));
    };

    const openSettings = () => {
        draft.guard(() => {
            void navigate({ to: "/settings/profile" });
        });
    };

    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger
                    aria-label={`${copy.a11ySwitch.value}: ${name}`}
                    render={
                        render ?? (
                            <Button
                                variant="ghost"
                                className="text-app-ink min-w-0 shrink justify-start gap-2 px-2 text-start"
                            />
                        )
                    }
                >
                    <HugeiconsIcon className="shrink-0 opacity-65" icon={Home01Icon} size={16} strokeWidth={1.6} />
                    <span className="text-app-label min-w-0 flex-1 truncate font-[550] tracking-[-0.01em]">{name}</span>
                    <HugeiconsIcon className="shrink-0 opacity-60" icon={UnfoldMoreIcon} size={14} strokeWidth={1.6} />
                </DropdownMenuTrigger>
                <DropdownMenuContent align={align} className="w-64" side="bottom" sideOffset={sideOffset}>
                    <DropdownMenuGroup>
                        <DropdownMenuLabel>{copy.a11ySwitch}</DropdownMenuLabel>
                        <DropdownMenuItem onClick={() => requestSwitch(null)}>
                            <span className="min-w-0 flex-1">{copy.personal}</span>
                            {profileId === null ? (
                                <HugeiconsIcon icon={Tick02Icon} size={15} strokeWidth={1.8} />
                            ) : null}
                        </DropdownMenuItem>
                        {profiles.map((profile) => (
                            <DropdownMenuItem key={profile.id} onClick={() => requestSwitch(profile.id)}>
                                <span className="min-w-0 flex-1 wrap-anywhere">{profile.name}</span>
                                {profile.id === profileId ? (
                                    <HugeiconsIcon icon={Tick02Icon} size={15} strokeWidth={1.8} />
                                ) : null}
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuGroup>
                    {joinedProfiles.length > 0 ? (
                        <>
                            <DropdownMenuSeparator />
                            <DropdownMenuGroup>
                                <DropdownMenuLabel>{shareCopy.sharedWithYou}</DropdownMenuLabel>
                                {joinedProfiles.map((profile) => (
                                    <DropdownMenuItem
                                        key={profile.profileId}
                                        onClick={() => requestSwitch(profile.profileId)}
                                    >
                                        <span className="flex min-w-0 flex-1 flex-col">
                                            <span className="wrap-anywhere">{profile.look.name}</span>
                                            {profile.ownerName === null ? null : (
                                                <span className="text-app-caption text-app-muted">
                                                    {shareCopy.ownerOf({ name: profile.ownerName })}
                                                </span>
                                            )}
                                        </span>
                                        {profile.profileId === profileId ? (
                                            <HugeiconsIcon icon={Tick02Icon} size={15} strokeWidth={1.8} />
                                        ) : null}
                                    </DropdownMenuItem>
                                ))}
                            </DropdownMenuGroup>
                        </>
                    ) : null}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={newProfile}>{copy.newProfile}</DropdownMenuItem>
                    <DropdownMenuItem onClick={openSettings}>{copy.profileSettings}</DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            {creating ? (
                <ProfileEditor
                    key="new"
                    onClose={() => setCreating(false)}
                    onCreated={(id) => {
                        void switchTo(id);
                    }}
                    open
                    profiles={profiles}
                    target={null}
                />
            ) : null}
        </>
    );
}
