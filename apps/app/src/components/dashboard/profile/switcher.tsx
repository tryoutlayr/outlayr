import Home01Icon from "@hugeicons/core-free-icons/Home01Icon";
import PlusSignIcon from "@hugeicons/core-free-icons/PlusSignIcon";
import Settings02Icon from "@hugeicons/core-free-icons/Settings02Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import UnfoldMoreIcon from "@hugeicons/core-free-icons/UnfoldMoreIcon";
import UserAdd01Icon from "@hugeicons/core-free-icons/UserAdd01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import { useMatch, useNavigate } from "@tanstack/react-router";
import { useToast } from "panelui-web/toast";
import { useState } from "react";
import { useIntlayer } from "react-intlayer";

import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useFreePlan } from "@/lib/account-state";
import { openPaywall } from "@/lib/paywall-trigger";
import { activeProfileOf, profileLook, profilesOf, profilesQuery } from "@/lib/profile-registry";
import { joinedLook, joinedProfileOf, useJoinedProfiles, useProfileSharingEnabled } from "@/lib/profile-sharing";
import { switchToProfile } from "@/lib/profile-switch";
import { cn } from "@/lib/utils";

import { ProfileEditor } from "./editor";
import { PERSONAL_LOOK, ProfileTile } from "./tile";

export function ProfileSwitcher({ className }: { className?: string }) {
    const copy = useIntlayer("profiles");
    const shareCopy = useIntlayer("profile-sharing");
    const loaded = useMatch({ from: "/_account/_app", select: (match) => match.loaderData, shouldThrow: false });
    const registry = useQuery(profilesQuery);
    const free = useFreePlan();
    const navigate = useNavigate();
    const toast = useToast();
    const joinedProfiles = useJoinedProfiles();
    const sharing = useProfileSharingEnabled();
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
            toast.add({ title: copy.switchFailed.value, type: "destructive" });
        }
    };

    const newProfile = () => {
        if (free) {
            openPaywall("profiles");
            return;
        }
        setCreating(true);
    };

    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger
                    aria-label={`${copy.a11ySwitch.value}: ${name}`}
                    className={cn(
                        "hover:bg-app-hover data-popup-open:bg-app-hover focus-visible:ring-ring text-app-ink rounded-app-sm flex h-8 min-w-0 items-center gap-2 px-2 text-start transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset",
                        className
                    )}
                    type="button"
                >
                    <HugeiconsIcon className="shrink-0 opacity-65" icon={Home01Icon} size={16} strokeWidth={1.6} />
                    <span className="text-app-label min-w-0 flex-1 truncate font-[550] tracking-[-0.01em]">{name}</span>
                    <HugeiconsIcon className="shrink-0 opacity-60" icon={UnfoldMoreIcon} size={14} strokeWidth={1.6} />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-64" side="bottom" sideOffset={6}>
                    <DropdownMenuGroup>
                        <DropdownMenuLabel>{copy.title}</DropdownMenuLabel>
                        <DropdownMenuItem onClick={() => switchTo(null).catch(() => undefined)}>
                            <ProfileTile look={PERSONAL_LOOK} size="sm" />
                            <span className="min-w-0 flex-1">{copy.personal}</span>
                            {profileId === null ? <HugeiconsIcon icon={Tick02Icon} size={15} /> : null}
                        </DropdownMenuItem>
                        {profiles.map((profile) => (
                            <DropdownMenuItem
                                key={profile.id}
                                onClick={() => switchTo(profile.id).catch(() => undefined)}
                            >
                                <ProfileTile look={profileLook(profile)} size="sm" />
                                <span className="min-w-0 flex-1">{profile.name}</span>
                                {profile.id === profileId ? <HugeiconsIcon icon={Tick02Icon} size={15} /> : null}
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
                                        onClick={() => switchTo(profile.profileId).catch(() => undefined)}
                                    >
                                        <ProfileTile look={joinedLook(profile)} size="sm" />
                                        <span className="flex min-w-0 flex-1 flex-col">
                                            <span>{profile.look.name}</span>
                                            {profile.ownerName === null ? null : (
                                                <span className="text-app-caption text-app-muted">
                                                    {shareCopy.ownerOf({ name: profile.ownerName })}
                                                </span>
                                            )}
                                        </span>
                                        {profile.profileId === profileId ? (
                                            <HugeiconsIcon icon={Tick02Icon} size={15} />
                                        ) : null}
                                    </DropdownMenuItem>
                                ))}
                            </DropdownMenuGroup>
                        </>
                    ) : null}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={newProfile}>
                        <HugeiconsIcon icon={PlusSignIcon} strokeWidth={2} />
                        {copy.newProfile}
                    </DropdownMenuItem>
                    {sharing && active ? (
                        <DropdownMenuItem onClick={() => navigate({ to: "/settings/profile" }).catch(() => undefined)}>
                            <HugeiconsIcon icon={UserAdd01Icon} strokeWidth={2} />
                            {shareCopy.inviteTo({ name: active.name })}
                        </DropdownMenuItem>
                    ) : null}
                    <DropdownMenuItem onClick={() => navigate({ to: "/settings/profile" }).catch(() => undefined)}>
                        <HugeiconsIcon icon={Settings02Icon} strokeWidth={2} />
                        {copy.profileSettings}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            {creating ? (
                <ProfileEditor
                    key="new"
                    onClose={() => setCreating(false)}
                    onCreated={(id) => switchTo(id).catch(() => undefined)}
                    open
                    profiles={profiles}
                    target={null}
                />
            ) : null}
        </>
    );
}
