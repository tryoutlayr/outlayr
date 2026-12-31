import type { ReferralOverview } from "@outlayr/backend/confect/referrals.spec";
import { api } from "@outlayr/backend/convex/_generated/api";
import {
    normalizeReferralCode,
    REFERRAL_DAYS_TO_EARN,
    REFERRAL_YEARLY_CAP,
    referralLink,
    referralsEarnOnPayment,
} from "@outlayr/money/contract";
import { earnedThisYear, rewardsToAnnounce } from "@outlayr/money/referrals";
import { useWhen } from "@outlayr/shared/lifecycle";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useId, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";
import { Skeleton } from "skullet/react";

import { Empty } from "@/components/dashboard/home/empty";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogClose, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { flowMotion } from "@/components/ui/flow-motion";
import { Input } from "@/components/ui/input";
import { LoadError, StaleLine, useKeptFailure } from "@/components/ui/load-error";
import { RecoveryStatus, useRecovery } from "@/components/ui/recovery";
import { SwapText } from "@/components/ui/swap-text";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { toast } from "@/components/ui/toast";
import { referralsQuery } from "@/lib/account-state";
import { convexClient } from "@/lib/convex";
import { redeemInvite } from "@/lib/referrals";
import type { Refusal } from "@/lib/referrals";
import { settleJob } from "@/lib/settle";

import { SettingsDialogContent } from "./dialog-content";
import { SettingsDialogFooter } from "./dialog-footer";
import { SectionHead, SettingRow, SettingsSection, StatStrip } from "./parts";
import { SETTING_FIELD_IDS } from "./registry";

type Friend = ReferralOverview["friends"][number];

const SEEN_KEY = "outlayr-referral-reward-seen";

const readSeen = () => {
    try {
        return Number(localStorage.getItem(SEEN_KEY) ?? 0);
    } catch {
        return 0;
    }
};

const writeSeen = (seenAt: number) => {
    try {
        localStorage.setItem(SEEN_KEY, String(seenAt));
    } catch {
        // Blocked storage only means the note can show again next visit.
    }
};

function useCopy() {
    const copy = useIntlayer("dashboard-invite");
    return async (value: string) => {
        try {
            await navigator.clipboard.writeText(value);
            toast(copy.copied.value);
        } catch {
            toast.error(copy.copyFailed.value);
        }
    };
}

function useShareInvite(code: string | null) {
    const copy = useIntlayer("dashboard-invite");
    const copyValue = useCopy();
    const { locale } = useLocale();
    return async () => {
        if (code === null) {
            return;
        }
        const link = `https://${referralLink(code, locale)}`;
        const text = copy.shareMessage({ code, link }).value;
        if (navigator.canShare?.({ text })) {
            await navigator.share({ text }).catch(() => undefined);
            return;
        }
        await copyValue(text);
    };
}

function CopyButton({ label, value }: { label?: ReactNode; value: string }) {
    const copy = useIntlayer("dashboard-invite");
    const copyValue = useCopy();
    const write = () => {
        void copyValue(value);
    };
    return (
        <Button className="ms-1 shrink-0" data-setting-control="" onClick={write} size="sm" variant="outline">
            {label ?? copy.copy}
        </Button>
    );
}

function ClaimBody({
    code,
    name,
    onClose,
    onRefused,
}: {
    code: string;
    name: string | null;
    onClose: () => void;
    onRefused: (reason: Refusal) => void;
}) {
    const copy = useIntlayer("dashboard-invite");
    const recovery = useRecovery();
    const [busy, setBusy] = useState(false);
    const [paid] = useState(() => referralsEarnOnPayment(Date.now()));
    let shared = paid ? copy.claim.sharedFriendPaid : copy.claim.sharedFriend({ days: REFERRAL_DAYS_TO_EARN });
    if (name) {
        shared = paid ? copy.claim.sharedPaid({ name }) : copy.claim.shared({ days: REFERRAL_DAYS_TO_EARN, name });
    }
    const claim = () => {
        if (busy || recovery.limited) {
            return;
        }
        setBusy(true);
        recovery.clear();
        return redeemInvite(code).then((result) => {
            setBusy(false);
            if (result.kind === "claimed") {
                toast(copy.claim.claimed.value);
                onClose();
                return;
            }
            if (result.kind === "rateLimited") {
                recovery.rateLimit(result.retryAfter);
                return;
            }
            if (result.kind === "unavailable") {
                recovery.unavailable();
                return;
            }
            if (result.kind === "offline") {
                onRefused("offline");
                return;
            }
            onRefused(result.status);
        });
    };
    return (
        <>
            <DialogHeader>
                <DialogTitle>{name ? copy.claim.title({ name }) : copy.claim.titleFriend}</DialogTitle>
                <DialogDescription>{copy.claim.startsNow}</DialogDescription>
            </DialogHeader>
            <DialogBody>
                <p className="text-app-muted text-app-body">{shared}</p>
            </DialogBody>
            <SettingsDialogFooter>
                {recovery.failure ? (
                    <span className="mr-auto">
                        <RecoveryStatus failure={recovery.failure} onRetry={claim} provider="billing" />
                    </span>
                ) : null}
                <DialogClose render={<Button className="h-app-control!" disabled={busy} variant="ghost" />}>
                    {copy.claim.notNow}
                </DialogClose>
                <Button variant="default" aria-busy={busy} disabled={busy || recovery.blocked} onClick={claim}>
                    <SwapText swapKey={busy}>{busy ? copy.claim.claiming : copy.claim.confirm}</SwapText>
                </Button>
            </SettingsDialogFooter>
        </>
    );
}

function ClaimDialog({
    claim,
    onClose,
    onRefused,
    open,
}: {
    claim: { code: string; name: string | null } | null;
    onClose: () => void;
    onRefused: (reason: Refusal) => void;
    open: boolean;
}) {
    return (
        <Dialog onOpenChange={(next) => next || onClose()} open={open}>
            <SettingsDialogContent>
                {claim ? (
                    <ClaimBody code={claim.code} name={claim.name} onClose={onClose} onRefused={onRefused} />
                ) : null}
            </SettingsDialogContent>
        </Dialog>
    );
}

function EnterCode() {
    const copy = useIntlayer("dashboard-invite");
    const formId = useId();
    const inputId = useId();
    const [typed, setTyped] = useState("");
    const [problem, setProblem] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [claim, setClaim] = useState<{ code: string; name: string | null } | null>(null);
    const [claiming, setClaiming] = useState(false);
    const submit = (event: FormEvent) => {
        event.preventDefault();
        const code = normalizeReferralCode(typed);
        if (code === null) {
            setProblem(copy.wrongCode.value);
            return;
        }
        setBusy(true);
        setProblem(null);
        return settleJob(
            async () => {
                const inviter = await convexClient().query(api.referrals.inviter, { code });
                if (inviter === null) {
                    setProblem(copy.refusal.invalid.value);
                } else {
                    setClaim({ code, name: inviter.name });
                    setClaiming(true);
                }
            },
            { done: () => setBusy(false), failed: () => setProblem(copy.refusal.offline.value) }
        );
    };
    return (
        <SettingsSection field={SETTING_FIELD_IDS.inviteRedeem} title={copy.enter}>
            <form id={formId} onSubmit={submit}>
                <SettingRow
                    hint={
                        <SwapText swapKey={problem ?? ""}>
                            {problem ? (
                                <span className="text-destructive" role="alert">
                                    {problem}
                                </span>
                            ) : (
                                copy.codePlaceholder
                            )}
                        </SwapText>
                    }
                    label={copy.codeLabel}
                    labelFor={inputId}
                >
                    <Input
                        aria-invalid={problem ? true : undefined}
                        autoCapitalize="characters"
                        autoComplete="off"
                        className="font-app-mono max-sm:text-base sm:w-56"
                        data-setting-control=""
                        id={inputId}
                        onChange={(event) => {
                            setTyped(event.target.value);
                            setProblem(null);
                        }}
                        placeholder={copy.codePlaceholder.value}
                        spellCheck={false}
                        value={typed}
                    />
                    <Button aria-busy={busy} disabled={busy} size="sm" type="submit" variant="outline">
                        <SwapText swapKey={busy}>{busy ? copy.checking : copy.apply}</SwapText>
                    </Button>
                </SettingRow>
            </form>
            <ClaimDialog
                claim={claim}
                onClose={() => {
                    setClaiming(false);
                    setClaim(null);
                    setTyped("");
                }}
                onRefused={(reason) => {
                    setClaiming(false);
                    setProblem(copy.refusal[reason].value);
                }}
                open={claiming}
            />
        </SettingsSection>
    );
}

function FriendsCard({
    friends,
    loading,
    now,
    onShare,
}: {
    friends: readonly Friend[];
    loading: boolean;
    now: number;
    onShare: () => void;
}) {
    const copy = useIntlayer("dashboard-invite");
    const { locale } = useLocale();
    const thisYear = new Date(now).getFullYear();
    const rewardDate = (at: number) =>
        new Date(at).toLocaleDateString(locale, {
            day: "numeric",
            month: "short",
            year: new Date(at).getFullYear() === thisYear ? undefined : "numeric",
        });
    const paid = referralsEarnOnPayment(now);
    const progressOf = (friend: Friend) => {
        if (friend.rewardedAt !== null) {
            const date = rewardDate(friend.rewardedAt);
            return referralsEarnOnPayment(friend.rewardedAt)
                ? copy.bought({ date })
                : copy.done({ date, days: Math.max(friend.daysLogged, REFERRAL_DAYS_TO_EARN) });
        }
        if (!paid) {
            return copy.logged({ days: friend.daysLogged, total: REFERRAL_DAYS_TO_EARN });
        }
        return friend.status === "counting" ? copy.waiting : null;
    };
    const ordered = friends.toSorted((a, b) => (b.rewardedAt ?? 0) - (a.rewardedAt ?? 0));
    const count = friends.length;
    return (
        <SettingsSection
            action={count ? copy.joinedCount({ count }) : undefined}
            field={SETTING_FIELD_IDS.inviteFriends}
            title={copy.friends}
        >
            {count === 0 ? (
                <Skeleton loading={loading}>
                    <Empty
                        action={
                            <Button onClick={onShare} variant="outline">
                                {copy.share}
                            </Button>
                        }
                        body={paid ? copy.emptyBodyPaid : copy.emptyBody({ days: REFERRAL_DAYS_TO_EARN })}
                        kind="panel"
                        title={copy.emptyTitle}
                    />
                </Skeleton>
            ) : (
                <Table aria-label={copy.friends.value}>
                    <TableHeader>
                        <TableRow>
                            <TableHead>{copy.name}</TableHead>
                            <TableHead>{copy.progress}</TableHead>
                            <TableHead align="end">{copy.monthsEarned}</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {ordered.map((friend) => {
                            const name = friend.name ?? copy.unnamed.value;
                            return (
                                <TableRow key={friend.id}>
                                    <TableCell className="font-medium wrap-anywhere">{name}</TableCell>
                                    <TableCell className="text-app-muted text-app-label">
                                        {progressOf(friend)}
                                    </TableCell>
                                    <TableCell align="end" className="whitespace-nowrap">
                                        <span
                                            className={
                                                friend.status === "rewarded"
                                                    ? "text-app-ink text-app-label"
                                                    : "text-app-muted text-app-label"
                                            }
                                        >
                                            {copy.status[friend.status]}
                                        </span>
                                    </TableCell>
                                </TableRow>
                            );
                        })}
                    </TableBody>
                </Table>
            )}
        </SettingsSection>
    );
}

function LandedLine({ label, value }: { label: ReactNode; value: ReactNode }) {
    return (
        <div className="border-app-rule text-app-body flex items-center justify-between gap-4 border-t py-3">
            <span className="text-app-muted">{label}</span>
            <span className="font-medium">{value}</span>
        </div>
    );
}

function RewardLanded({ onShare, overview }: { onShare: () => void; overview: ReferralOverview }) {
    const copy = useIntlayer("dashboard-invite");
    const { unnamed } = copy;
    const { usage } = useIntlayer("dashboard-settings");
    const { locale } = useLocale();
    const [seenAt, setSeenAt] = useState(readSeen);
    const [deferred, setDeferred] = useState(false);
    const [now] = useState(() => Date.now());
    const fresh = rewardsToAnnounce(overview.friends, seenAt, now);
    const latest = Math.max(0, ...fresh.map((friend) => friend.rewardedAt ?? 0));
    const [shown, setShown] = useState<{ at: number; friends: readonly Friend[] }>({ at: 0, friends: [] });
    if (latest > shown.at) {
        setShown({ at: latest, friends: fresh });
    }
    const dismiss = () => {
        writeSeen(shown.at);
        setSeenAt(shown.at);
    };
    const count = shown.friends.length;
    const [first] = shown.friends;
    const name = first?.name ?? unnamed.value;
    const paid = shown.friends.every((friend) => referralsEarnOnPayment(friend.rewardedAt ?? now));
    let who = paid ? copy.landed.whoManyPaid({ count }) : copy.landed.whoMany({ count, days: REFERRAL_DAYS_TO_EARN });
    if (count === 1) {
        who = paid ? copy.landed.whoPaid({ name }) : copy.landed.who({ days: REFERRAL_DAYS_TO_EARN, name });
    }
    const until = overview.promoEndsAt;
    const banked = overview.bankedMonths > 0 || until === null;
    return (
        <Dialog onOpenChange={(next) => next || setDeferred(true)} open={shown.at > seenAt && !deferred}>
            <SettingsDialogContent>
                <DialogHeader>
                    <DialogTitle>{who}</DialogTitle>
                    <DialogDescription>
                        {count === 1 ? copy.landed.earnedOne : copy.landed.earnedMany({ count })}
                    </DialogDescription>
                </DialogHeader>
                <DialogBody>
                    <LandedLine
                        label={banked ? copy.landed.starts : copy.landed.until}
                        value={
                            banked || until === null
                                ? copy.landed.after
                                : new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(until)
                        }
                    />
                    <LandedLine
                        label={copy.landed.fromFriends}
                        value={
                            <>
                                {earnedThisYear(overview.friends, now)}{" "}
                                {usage.ofCapacity({ count: REFERRAL_YEARLY_CAP })}
                            </>
                        }
                    />
                </DialogBody>
                <SettingsDialogFooter>
                    <Button onClick={dismiss} variant="ghost">
                        {copy.landed.done}
                    </Button>
                    <Button
                        onClick={() => {
                            dismiss();
                            onShare();
                        }}
                    >
                        {copy.landed.another}
                    </Button>
                </SettingsDialogFooter>
            </SettingsDialogContent>
        </Dialog>
    );
}

export function Invite() {
    const copy = useIntlayer("dashboard-invite");
    const { sections, usage } = useIntlayer("dashboard-settings");
    const { locale } = useLocale();
    const query = useQuery(referralsQuery);
    const overview = query.data ?? null;
    const { data: minted, mutate: mint } = useMutation({
        mutationFn: () => convexClient().mutation(api.referrals.ensureCode, {}),
        retry: 3,
    });
    const unminted = overview !== null && overview.code === null;
    useWhen(unminted, () => {
        mint();
    });
    const code = overview?.code ?? minted ?? null;
    const [now] = useState(() => Date.now());
    const share = useShareInvite(code);
    const friends = overview?.friends ?? [];
    const loading = overview === null;
    const failure = query.error ?? new Error("The invite did not load");
    const firstLoad = useKeptFailure(query.error, query.isPending);

    if (query.data === undefined && firstLoad.error) {
        return (
            <div className="flex min-w-0 flex-col gap-6 pb-8 max-sm:gap-5" ref={flowMotion}>
                <SectionHead title={sections.invite} />
                <SettingsSection title={copy.friends}>
                    <LoadError
                        error={firstLoad.error}
                        kind="panel"
                        onRetry={() => query.refetch()}
                        retrying={firstLoad.retrying}
                        title={copy.loadFailed}
                        works={copy.works}
                    />
                </SettingsSection>
            </div>
        );
    }

    const earned = earnedThisYear(friends, now);
    const logging = friends.filter((friend) => friend.status === "counting").length;
    const shownCode = code ?? "········";
    const shownLink = `https://${referralLink(shownCode, locale)}`;
    return (
        <>
            <div className="flex min-w-0 flex-col gap-6 pb-8 max-sm:gap-5" ref={flowMotion}>
                <SectionHead
                    action={
                        <Button data-setting-control="" disabled={code === null} onClick={share} variant="default">
                            {copy.share}
                        </Button>
                    }
                    title={sections.invite}
                />
                {query.isError ? (
                    <StaleLine
                        at={query.dataUpdatedAt}
                        error={failure}
                        onRetry={() => query.refetch()}
                        retrying={query.isFetching}
                        works={copy.works}
                    />
                ) : null}
                <Skeleton loading={loading}>
                    <StatStrip
                        items={[
                            { caption: usage.thisYear, label: copy.monthsEarned, value: String(earned) },
                            {
                                label: copy.yearlyLimit,
                                value: String(REFERRAL_YEARLY_CAP),
                            },
                            {
                                caption: friends.length === 0 ? copy.noneYet : copy.stillLogging({ count: logging }),
                                label: copy.friends,
                                value: String(friends.length),
                            },
                            {
                                label: copy.status.counting,
                                value: String(logging),
                            },
                        ]}
                    />
                </Skeleton>
                <SettingsSection title={copy.yourInvite}>
                    <p className="text-app-body py-3">{copy.headline}</p>
                    <Skeleton loading={code === null}>
                        <SettingRow
                            field={SETTING_FIELD_IDS.inviteLink}
                            hint={<span className="block break-all select-all">{shownLink}</span>}
                            label={copy.yourLink}
                        >
                            <CopyButton value={shownLink} />
                        </SettingRow>
                        <SettingRow field={SETTING_FIELD_IDS.inviteCode} label={copy.yourCode}>
                            <span className="text-app-body font-medium select-all">{shownCode}</span>
                            <CopyButton value={shownCode} />
                        </SettingRow>
                    </Skeleton>
                    <p className="text-app-muted text-app-label py-3">
                        {referralsEarnOnPayment(now)
                            ? copy.footnotePaid({ cap: REFERRAL_YEARLY_CAP })
                            : copy.footnote({ cap: REFERRAL_YEARLY_CAP, days: REFERRAL_DAYS_TO_EARN })}
                    </p>
                </SettingsSection>
                <FriendsCard friends={friends} loading={loading} now={now} onShare={share} />
                {overview?.canRedeem ? <EnterCode /> : null}
            </div>
            {overview ? <RewardLanded onShare={share} overview={overview} /> : null}
        </>
    );
}
