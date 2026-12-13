import Home01Icon from "@hugeicons/core-free-icons/Home01Icon";
import PlusSignIcon from "@hugeicons/core-free-icons/PlusSignIcon";
import Settings02Icon from "@hugeicons/core-free-icons/Settings02Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import UnfoldMoreIcon from "@hugeicons/core-free-icons/UnfoldMoreIcon";
import UserAdd01Icon from "@hugeicons/core-free-icons/UserAdd01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useQuery } from "@tanstack/react-query";
import { useMatch, useNavigate } from "@tanstack/react-router";
import { Menu } from "panelui-web/menu";
import { useToast } from "panelui-web/toast";
import { useState } from "react";
import { useIntlayer } from "react-intlayer";

import { MenuContent } from "@/components/ui/menu-content";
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
            <Menu>
                <Menu.Trigger
                    aria-label={`${copy.a11ySwitch.value}: ${name}`}
                    className={cn(
                        "app-brand group/brand hover:bg-app-hover data-[popup-open]:bg-app-hover focus-visible:ring-ring rounded-app-sm flex h-8 min-w-0 items-center gap-2 px-2 text-start outline-none focus-visible:ring-2 focus-visible:ring-inset",
                        className
                    )}
                >
                    <HugeiconsIcon
                        className="text-muted-foreground shrink-0"
                        icon={Home01Icon}
                        size={16}
                        strokeWidth={1.6}
                    />
                    <span className="text-app-label min-w-0 flex-1 truncate font-[550] tracking-[-0.01em]">{name}</span>
                    <HugeiconsIcon
                        className="app-brand-chevron text-muted-foreground shrink-0"
                        icon={UnfoldMoreIcon}
                        size={14}
                        strokeWidth={1.6}
                    />
                </Menu.Trigger>
                <MenuContent align="start" className="w-64" side="bottom" sideOffset={6}>
                    <Menu.Group>
                        <Menu.GroupLabel>{copy.title}</Menu.GroupLabel>
                        <Menu.Item onClick={() => switchTo(null).catch(() => undefined)}>
                            <ProfileTile look={PERSONAL_LOOK} size="sm" />
                            <span className="min-w-0 flex-1 truncate">{copy.personal}</span>
                            {profileId === null ? <HugeiconsIcon icon={Tick02Icon} size={15} /> : null}
                        </Menu.Item>
                        {profiles.map((profile) => (
                            <Menu.Item key={profile.id} onClick={() => switchTo(profile.id).catch(() => undefined)}>
                                <ProfileTile look={profileLook(profile)} size="sm" />
                                <span className="min-w-0 flex-1 truncate">{profile.name}</span>
                                {profile.id === profileId ? <HugeiconsIcon icon={Tick02Icon} size={15} /> : null}
                            </Menu.Item>
                        ))}
                    </Menu.Group>
                    {joinedProfiles.length > 0 ? (
                        <>
                            <Menu.Separator />
                            <Menu.Group>
                                <Menu.GroupLabel>{shareCopy.sharedWithYou}</Menu.GroupLabel>
                                {joinedProfiles.map((profile) => (
                                    <Menu.Item
                                        key={profile.profileId}
                                        onClick={() => switchTo(profile.profileId).catch(() => undefined)}
                                    >
                                        <ProfileTile look={joinedLook(profile)} size="sm" />
                                        <span className="flex min-w-0 flex-1 flex-col">
                                            <span className="truncate">{profile.look.name}</span>
                                            {profile.ownerName === null ? null : (
                                                <span className="text-muted-foreground truncate text-xs">
                                                    {shareCopy.ownerOf({ name: profile.ownerName })}
                                                </span>
                                            )}
                                        </span>
                                        {profile.profileId === profileId ? (
                                            <HugeiconsIcon icon={Tick02Icon} size={15} />
                                        ) : null}
                                    </Menu.Item>
                                ))}
                            </Menu.Group>
                        </>
                    ) : null}
                    <Menu.Separator />
                    <Menu.Item onClick={newProfile}>
                        <HugeiconsIcon icon={PlusSignIcon} strokeWidth={2} />
                        {copy.newProfile}
                    </Menu.Item>
                    {sharing && active ? (
                        <Menu.Item onClick={() => navigate({ to: "/settings/profile" }).catch(() => undefined)}>
                            <HugeiconsIcon icon={UserAdd01Icon} strokeWidth={2} />
                            {shareCopy.inviteTo({ name: active.name })}
                        </Menu.Item>
                    ) : null}
                    <Menu.Item onClick={() => navigate({ to: "/settings/profile" }).catch(() => undefined)}>
                        <HugeiconsIcon icon={Settings02Icon} strokeWidth={2} />
                        {copy.profileSettings}
                    </Menu.Item>
                </MenuContent>
            </Menu>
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
