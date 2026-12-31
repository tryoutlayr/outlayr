import Copy01Icon from "@hugeicons/core-free-icons/Copy01Icon";
import DoorOpenIcon from "@hugeicons/core-free-icons/DoorOpenIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { api } from "@outlayr/backend/convex/_generated/api";
import { useMirror } from "@outlayr/shared/lifecycle";
import { useMatch } from "@tanstack/react-router";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { figureOf, foldFees } from "@/components/dashboard/home/rows";
import { ProfileEditor } from "@/components/dashboard/profile/editor";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { Button } from "@/components/ui/button";
import { flowMotion } from "@/components/ui/flow-motion";
import { toast } from "@/components/ui/toast";
import { convexClient } from "@/lib/convex";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { authorBucket, authorId, FORMER_AUTHORS, unsentOf } from "@/lib/profile-authors";
import { noteProfileDeleted } from "@/lib/profile-loss";
import { activeProfileOf, useLedgerProfiles } from "@/lib/profile-registry";
import type { LedgerProfile } from "@/lib/profile-registry";
import {
    PROFILE_SEAT_LIMIT,
    joinedProfileOf,
    ownerOf,
    profileInviteLink,
    seatCountOf,
    useJoinedProfiles,
    useProfileMembers,
    useProfileSharingEnabled,
} from "@/lib/profile-sharing";
import type { JoinedProfile, ProfileMember, ProfileMembersView } from "@/lib/profile-sharing";
import { removeProfileAndSwitch } from "@/lib/profile-switch";
import { deleteProfile } from "@/lib/profile-writes";
import { settleJob } from "@/lib/settle";
import { cn } from "@/lib/utils";

import { SettingsConfirmDialog } from "./dialog-footer";
import { SectionHead, SettingRow, SettingsSection } from "./parts";
import { SETTING_FIELD_IDS } from "./registry";

const formatDay = (locale: string, ms: number) =>
    new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(ms));

const formatMonth = (locale: string, day: string) =>
    new Intl.DateTimeFormat(locale, { month: "long", timeZone: "UTC" }).format(
        new Date(`${day.slice(0, 7)}-01T00:00:00Z`)
    );

/** A member's net for the month: kept money reads income, overspending reads spend. */
const splitTone = (total: number) => {
    if (total === 0) {
        return "text-app-muted";
    }
    if (total < 0) {
        return "text-app-spend";
    }
    return "text-app-income";
};

const nameOf = (active: LedgerProfile | null, joined: JoinedProfile | null, personal: string) =>
    active?.name ?? joined?.look.name ?? personal;

const DANGER_TEXT =
    "text-destructive hover:text-destructive h-auto px-0 text-app-label font-medium hover:bg-transparent hover:underline";

async function copyText(text: string) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        return false;
    }
}

function InviteCard({
    code,
    expiresAt,
    failed,
    full,
    name,
    onRetry,
    seats,
}: {
    code: string | null;
    expiresAt: number | null;
    failed: boolean;
    full: boolean;
    name: string;
    onRetry: () => void;
    seats: number;
}) {
    const copy = useIntlayer("profile-sharing");
    const { retry } = useIntlayer("dashboard-settings").frame;
    const { locale } = useLocale();
    const [copyFailed, setCopyFailed] = useState(false);
    if (full) {
        return (
            <SettingsSection title={copy.invite.title}>
                <SettingRow hint={copy.invite.full({ limit: String(PROFILE_SEAT_LIMIT) })} label={copy.invite.title} />
            </SettingsSection>
        );
    }
    const expires = expiresAt === null ? null : copy.invite.expires({ date: formatDay(locale, expiresAt) }).value;
    const left = copy.invite.seatsLeft({ count: String(seats) }).value;
    const hint = `${expires === null ? "" : `${expires} · `}${left}. ${copy.invite.anyone.value}`;
    const copyLink = () => {
        if (code === null) {
            return;
        }
        setCopyFailed(false);
        void copyText(profileInviteLink(code)).then((ok) => {
            if (ok) {
                toast.success(copy.invite.copied.value);
                return;
            }
            setCopyFailed(true);
            toast.error(copy.invite.copyFailed.value);
        });
    };
    return (
        <SettingsSection title={copy.invite.title}>
            <SettingRow
                hint={
                    <>
                        <span className="block">{hint}</span>
                        {failed ? (
                            <span className="text-destructive mt-1 block" role="alert">
                                {copy.invite.failed}
                            </span>
                        ) : null}
                        {copyFailed ? (
                            <span className="text-destructive mt-1 block" role="alert">
                                {copy.invite.copyFailed}
                            </span>
                        ) : null}
                    </>
                }
                label={copy.inviteTo({ name })}
            >
                {failed ? (
                    <Button onClick={onRetry} size="sm" variant="outline">
                        {retry}
                    </Button>
                ) : null}
                <Button
                    className="ms-1"
                    data-setting-control=""
                    disabled={code === null}
                    onClick={copyLink}
                    size="sm"
                    variant="outline"
                >
                    <HugeiconsIcon icon={Copy01Icon} size={15} strokeWidth={2} />
                    {copy.invite.copy}
                </Button>
            </SettingRow>
        </SettingsSection>
    );
}

function MemberView({ member, onRemove, you }: { member: ProfileMember; onRemove: (() => void) | null; you: boolean }) {
    const copy = useIntlayer("profile-sharing");
    const { locale } = useLocale();
    const name = member.name ?? copy.memberUnknown.value;
    let hint: ReactNode;
    if (member.owner) {
        hint = copy.members.owner.value;
    } else if (member.joinedAt !== null) {
        hint = copy.members.joined({ date: formatDay(locale, member.joinedAt) }).value;
    }
    return (
        <SettingRow hint={hint} label={you ? copy.you.value : name}>
            {onRemove ? (
                <Button data-setting-control="" onClick={onRemove} size="sm" variant="outline">
                    {copy.members.remove}
                </Button>
            ) : null}
        </SettingRow>
    );
}

function MonthSplit({ members, viewerId }: { members: ProfileMembersView; viewerId: string | null }) {
    const copy = useIntlayer("profile-sharing");
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const { locale } = useLocale();
    const monthKey = ledger.today.slice(0, 7);
    const ownerId = ownerOf(members)?.id ?? null;
    const raw = new Map(ledger.books.transactions.map((row) => [row.localId, row]));
    const known = new Set(members.members.map((member) => member.id));
    const totals = new Map<string, { count: number; total: number }>();
    for (const row of foldFees(ledger.spending.rows.filter((each) => each.day.startsWith(monthKey)))) {
        if ("fromId" in row) {
            continue;
        }
        const source = raw.get(row.id);
        const id = authorBucket(
            authorId(source?.createdBy, source ? unsentOf(source) : false, ownerId, viewerId),
            known
        );
        if (id === null) {
            continue;
        }
        const figure = figureOf(ledger, row);
        const current = totals.get(id) ?? { count: 0, total: 0 };
        totals.set(id, {
            count: current.count + 1,
            total: current.total + (row.income ? figure.amount : -figure.amount),
        });
    }
    const former = totals.get(FORMER_AUTHORS);
    const splits = [
        ...members.members.map((member) => ({
            ...member,
            ...(totals.get(member.id) ?? { count: 0, total: 0 }),
        })),
        ...(former
            ? [{ count: former.count, id: FORMER_AUTHORS, name: copy.formerMembers.value, total: former.total }]
            : []),
    ];
    return (
        <SettingsSection title={copy.month.title({ month: formatMonth(locale, ledger.today) })}>
            {splits.map((split) => {
                const name = split.name ?? copy.memberUnknown.value;
                return (
                    <SettingRow
                        hint={copy.month.entries({ count: split.count })}
                        key={split.id}
                        label={split.id === viewerId ? copy.you : name}
                    >
                        <span
                            className={cn(
                                "font-app-mono font-medium whitespace-nowrap tabular-nums",
                                splitTone(split.total)
                            )}
                        >
                            {money(split.total, ledger.currency, "always")}
                        </span>
                    </SettingRow>
                );
            })}
        </SettingsSection>
    );
}

function DetailsCard({
    active,
    joined,
    name,
    ownerId,
    viewerId,
    onEdit,
}: {
    active: LedgerProfile | null;
    joined: JoinedProfile | null;
    name: string;
    ownerId: string | null;
    viewerId: string | null;
    onEdit: () => void;
}) {
    const copy = useIntlayer("profiles");
    const sharing = useIntlayer("profile-sharing");
    const { ledger } = useDashboard();
    const { locale } = useLocale();
    const owner = joined?.ownerName ?? null;
    const monthKey = ledger.today.slice(0, 7);
    let ownEntries = 0;
    if (joined !== null && viewerId !== null) {
        const raw = new Map(ledger.books.transactions.map((row) => [row.localId, row]));
        ownEntries = foldFees(ledger.rows.filter((row) => row.day.startsWith(monthKey))).filter((row) => {
            const source = raw.get(row.id);
            return authorId(source?.createdBy, source ? unsentOf(source) : false, ownerId, viewerId) === viewerId;
        }).length;
    }
    if (active === null && joined === null) {
        return (
            <SettingsSection title={copy.details}>
                <SettingRow field={SETTING_FIELD_IDS.profileName} hint={copy.personalLocked} label={copy.personal} />
                <SettingRow label={sharing.details.currency}>
                    <span className="text-app-body">{ledger.currency}</span>
                </SettingRow>
                <SettingRow label={sharing.members.owner}>
                    <span className="text-app-body">{sharing.you}</span>
                </SettingRow>
            </SettingsSection>
        );
    }
    return (
        <SettingsSection title={copy.details}>
            <SettingRow field={SETTING_FIELD_IDS.profileName} label={name}>
                {active === null ? null : (
                    <Button data-setting-control="" onClick={onEdit} size="sm" variant="outline">
                        {copy.edit}
                    </Button>
                )}
            </SettingRow>
            <SettingRow label={sharing.details.currency}>
                <span className="text-app-body">{ledger.currency}</span>
            </SettingRow>
            <SettingRow label={sharing.members.owner}>
                <span className="text-app-body">
                    {active === null ? (owner ?? sharing.memberUnknown) : sharing.you}
                </span>
            </SettingRow>
            {active === null ? (
                <SettingRow label={sharing.details.logged({ count: ownEntries })} />
            ) : (
                <SettingRow label={sharing.details.created}>
                    <span className="text-app-body">{formatDay(locale, active.dateCreated)}</span>
                </SettingRow>
            )}
        </SettingsSection>
    );
}

function InviteSection({
    active,
    enabled,
    members,
}: {
    active: LedgerProfile | null;
    enabled: boolean;
    members: ProfileMembersView | null | undefined;
}) {
    const sharing = useIntlayer("profile-sharing");
    const [issued, setIssued] = useState<{ code: string; expiresAt: number } | null>(null);
    const [inviteFailed, setInviteFailed] = useState(false);
    const issuing = useRef(false);
    const seats = seatCountOf(members);
    const full = seats >= PROFILE_SEAT_LIMIT;
    const liveCode = members?.invite?.code ?? null;
    const invite = !full && issued !== null && issued.code === liveCode ? issued : null;
    const canInvite = enabled && active !== null && !full;
    const profileName = active?.name ?? sharing.memberUnknown.value;

    const issue = () => {
        if (active === null || issuing.current) {
            return;
        }
        issuing.current = true;
        return settleJob(
            async () => {
                const next = await convexClient().mutation(api.profileSharing.createInvite, {
                    look: {
                        customColor: active.customColor,
                        emoji: active.emoji,
                        icon: active.icon,
                        imageColor: active.imageColor,
                        imageKey: active.imageKey,
                        name: active.name,
                    },
                    profileId: active.id,
                });
                setIssued(next);
                setInviteFailed(false);
            },
            { done: () => (issuing.current = false), failed: () => setInviteFailed(true) }
        );
    };

    useMirror([canInvite, seats, liveCode, active], () => {
        if (canInvite && !issuing.current) {
            void issue();
        }
    });

    if (canInvite) {
        return (
            <InviteCard
                code={invite?.code ?? null}
                expiresAt={invite?.expiresAt ?? null}
                failed={inviteFailed}
                full={false}
                name={profileName}
                onRetry={() => issue()}
                seats={PROFILE_SEAT_LIMIT - seats}
            />
        );
    }
    if (enabled && active !== null && full) {
        return (
            <InviteCard
                code={null}
                expiresAt={null}
                failed={false}
                full
                name={profileName}
                onRetry={() => undefined}
                seats={0}
            />
        );
    }
    return null;
}

export function ProfileSettings() {
    const copy = useIntlayer("profiles");
    const sharing = useIntlayer("profile-sharing");
    const { sections } = useIntlayer("dashboard-settings");
    const loaded = useMatch({ from: "/_account/_app", select: (match) => match.loaderData, shouldThrow: false });
    const profileId = loaded?.profileId ?? null;
    const viewerId = loaded?.userId ?? null;
    const profiles = useLedgerProfiles();
    const joinedProfiles = useJoinedProfiles();
    const active = activeProfileOf(profiles, profileId);
    const joined = joinedProfileOf(joinedProfiles, profileId);
    const members = useProfileMembers(profileId);
    const enabled = useProfileSharingEnabled();
    const committer = useLedgerCommitter();
    const { ledger } = useDashboard();
    const [editing, setEditing] = useState(false);
    const [confirming, setConfirming] = useState(false);
    const [leaving, setLeaving] = useState(false);
    const [busy, setBusy] = useState(false);
    const [removing, setRemoving] = useState<ProfileMember | null>(null);
    const [removingBusy, setRemovingBusy] = useState(false);
    const [deleteFailed, setDeleteFailed] = useState(false);
    const [leaveFailed, setLeaveFailed] = useState(false);
    const name = nameOf(active, joined, copy.personal.value);
    const memberCount = members?.members.length ?? 1;
    const ownerId = ownerOf(members)?.id ?? viewerId;

    const removeProfile = async () => {
        if (active === null || busy) {
            return;
        }
        setBusy(true);
        setDeleteFailed(false);
        try {
            await deleteProfile(active);
        } catch {
            setDeleteFailed(true);
            setBusy(false);
            toast.error(copy.deleteFailed.value);
            throw new Error("delete failed");
        }
        noteProfileDeleted(active.id);
        try {
            await removeProfileAndSwitch(active.id);
        } catch {
            setBusy(false);
            toast.error(copy.switchFailed.value);
            throw new Error("switch failed");
        }
    };

    const leave = async () => {
        if (profileId === null || busy) {
            return;
        }
        setBusy(true);
        setLeaveFailed(false);
        if (!(await committer.flushAll())) {
            toast.error(sharing.leave.unsynced.value);
            setLeaveFailed(true);
            setBusy(false);
            throw new Error("unsynced");
        }
        try {
            await convexClient().mutation(api.profileSharing.leave, { profileId });
        } catch {
            toast.error(sharing.leave.failed.value);
            setLeaveFailed(true);
            setBusy(false);
            throw new Error("leave failed");
        }
        try {
            await removeProfileAndSwitch(profileId);
        } catch {
            toast.error(copy.switchFailed.value);
            setLeaveFailed(true);
            setBusy(false);
            throw new Error("switch failed");
        }
    };

    const removeMember = () => {
        if (removing === null || profileId === null || removingBusy) {
            return;
        }
        setRemovingBusy(true);
        return convexClient()
            .mutation(api.profileSharing.removeMember, {
                memberId: removing.id,
                profileId,
            })
            .then(() => {
                setRemoving(null);
            })
            .catch(() => {
                toast.error(sharing.members.removeFailed.value);
                throw new Error("remove failed");
            })
            .finally(() => setRemovingBusy(false));
    };

    const role = members?.role ?? "member";
    const showingMembers = profileId !== null && members != null && (enabled || members.role === "member");
    const showingMonth = enabled && members != null && members.members.length > 1;
    const seats = seatCountOf(members);
    return (
        <>
            <div className="flex min-w-0 flex-col gap-6 pb-8 max-sm:gap-5" ref={flowMotion}>
                <SectionHead title={sections.profile} />
                <DetailsCard
                    active={active}
                    joined={joined}
                    name={name}
                    onEdit={() => setEditing(true)}
                    ownerId={ownerId}
                    viewerId={viewerId}
                />
                {showingMembers || showingMonth ? (
                    <div className="grid min-w-0 gap-6 @3xl:grid-cols-2">
                        {showingMembers && members != null ? (
                            <SettingsSection
                                action={sharing.members.count({
                                    count: String(seats),
                                    limit: String(PROFILE_SEAT_LIMIT),
                                })}
                                title={sharing.members.title}
                            >
                                {members.members.map((member) => (
                                    <MemberView
                                        key={member.id}
                                        member={member}
                                        onRemove={role === "owner" && !member.owner ? () => setRemoving(member) : null}
                                        you={member.id === viewerId}
                                    />
                                ))}
                            </SettingsSection>
                        ) : null}
                        {showingMonth ? <MonthSplit members={members} viewerId={viewerId} /> : null}
                    </div>
                ) : null}
                <InviteSection active={active} enabled={enabled} members={members} />
                {active === null ? null : (
                    <SettingsSection title={copy.deleteProfile}>
                        <SettingRow
                            hint={
                                <>
                                    <span className="block">
                                        {memberCount > 1
                                            ? sharing.deleteSharedBody({ count: String(memberCount) })
                                            : copy.deleteBody}
                                    </span>
                                    {deleteFailed ? (
                                        <span className="text-destructive mt-1 block" role="alert">
                                            {copy.deleteFailed}
                                        </span>
                                    ) : null}
                                </>
                            }
                            label={copy.deleteProfile}
                        >
                            <Button
                                className={DANGER_TEXT}
                                data-setting-control=""
                                disabled={busy}
                                onClick={() => setConfirming(true)}
                                variant="ghost"
                            >
                                {copy.delete}
                            </Button>
                        </SettingRow>
                    </SettingsSection>
                )}
                {joined === null ? null : (
                    <SettingsSection title={sharing.leave.label}>
                        <SettingRow
                            hint={
                                <>
                                    <span className="block">{sharing.leave.hint}</span>
                                    {leaveFailed ? (
                                        <span className="text-destructive mt-1 block" role="alert">
                                            {sharing.leave.failed}
                                        </span>
                                    ) : null}
                                </>
                            }
                            label={sharing.leave.label}
                        >
                            <Button
                                className={DANGER_TEXT}
                                data-setting-control=""
                                disabled={busy}
                                onClick={() => setLeaving(true)}
                                variant="ghost"
                            >
                                <HugeiconsIcon icon={DoorOpenIcon} size={15} strokeWidth={2} />
                                {sharing.leave.action}
                            </Button>
                        </SettingRow>
                    </SettingsSection>
                )}
            </div>

            {active && editing ? (
                <ProfileEditor
                    key={active.id}
                    onClose={() => setEditing(false)}
                    open
                    profiles={profiles}
                    target={active}
                />
            ) : null}

            <SettingsConfirmDialog
                action={copy.delete}
                body={
                    <span className="flex flex-col gap-2">
                        <span>
                            {memberCount > 1
                                ? sharing.deleteSharedBody({ count: String(memberCount) })
                                : copy.deleteBody}
                        </span>
                        <span className="text-app-muted">
                            {copy.entries}: <span className="font-app-mono tabular-nums">{ledger.rows.length}</span>
                        </span>
                    </span>
                }
                cancel={copy.cancel}
                onAction={() => removeProfile()}
                onOpenChange={(next) => (busy ? undefined : setConfirming(next))}
                open={confirming}
                title={copy.deleteTitle}
                tone="destructive"
            />
            <SettingsConfirmDialog
                action={sharing.leave.action}
                body={sharing.leave.body}
                cancel={copy.cancel}
                onAction={() => leave()}
                onOpenChange={(next) => (busy ? undefined : setLeaving(next))}
                open={leaving}
                title={sharing.leave.title({ name })}
                tone="destructive"
            />
            <SettingsConfirmDialog
                action={sharing.members.remove}
                body={sharing.members.removeBody}
                cancel={copy.cancel}
                onAction={removeMember}
                onOpenChange={(next) => (removingBusy ? undefined : setRemoving(next ? removing : null))}
                open={removing !== null}
                title={sharing.members.removeTitle({ name: removing?.name ?? sharing.memberUnknown.value })}
                tone="destructive"
            />
        </>
    );
}
