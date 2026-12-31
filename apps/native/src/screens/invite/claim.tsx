import { useAtomValue } from "@effect/atom-react/Hooks";
import {
    formatReferralCode,
    normalizeReferralCode,
    REFERRAL_DAYS_TO_EARN,
    referralsEarnOnPayment,
} from "@outlayr/money/contract";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import { Button } from "panelui-native/components/button";
import { useState } from "react";
import type { ReactNode } from "react";
import { View } from "react-native";
import Animated, { LinearTransition } from "react-native-reanimated";

import { InlineFailure } from "@/components/form/inline-failure";
import { StepCta } from "@/components/import-sheet/step-cta";
import { LinkRow } from "@/components/list/list-row";
import { AreaPicture } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { SettingsCard } from "@/components/settings/settings-card";
import { Text } from "@/components/text";
import { useLongWait } from "@/hooks/use-long-wait";
import { useTranslation } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import {
    announceClaim,
    cancelPendingClaim,
    claimInviteCommand,
    claimOnceSignedIn,
    confirmClaimOnAccount,
    inviterAtom,
    REFUSAL_COPY,
} from "@/lib/referrals";
import type { ClaimOutcome } from "@/lib/referrals";
import { useHaptics } from "@/lib/use-haptics";
import { FREE_COUNT, UNLIMITED } from "@/screens/paywall/also-rows";
import { SILENT } from "@/state/atom-command";
import { useAtomAction } from "@/state/use-atom-action";
import { EASE_OUT } from "@/theme/motion";

const PRO_ROWS = ["autolog", "currencies", "installments"] as const;
const MAKE_ROOM = LinearTransition.duration(220).easing(EASE_OUT);

export function InviteClaim() {
    const { code } = useLocalSearchParams<{ code?: string }>();
    const normalized = normalizeReferralCode(code ?? "");
    return normalized === null ? <DeadInvite /> : <Invite code={normalized} />;
}

function useLeave() {
    const router = useRouter();
    return () => (router.canGoBack() ? router.back() : router.replace("/"));
}

function InvitationPage({ children, title }: { children: ReactNode; title: string }) {
    const t = useTranslation();
    return (
        <AreaPage
            area="account"
            header={
                <View className="pt-8">
                    <AreaPicture title={title} />
                </View>
            }
            title={t("referrals.claim.nav")}
        >
            {children}
        </AreaPage>
    );
}

function DeadInvite() {
    const t = useTranslation();
    const leave = useLeave();
    return (
        <InvitationPage title={t("referrals.claim.unknown")}>
            <Button className="rounded-full" fullWidth onPress={leave} variant="primary">
                {t("common.done")}
            </Button>
        </InvitationPage>
    );
}

function Invite({ code }: { code: string }) {
    const t = useTranslation();
    const inviter = useAtomValue(inviterAtom(code));
    const known = AsyncResult.isSuccess(inviter) ? inviter.value : undefined;
    if (known === null) {
        return <DeadInvite />;
    }
    const name = known?.name ?? null;
    return (
        <InvitationPage title={name ? t("referrals.claim.title", { name }) : t("referrals.claim.titleFriend")}>
            <SettingsCard>
                <LinkRow
                    detail={formatReferralCode(code)}
                    icon="Gift"
                    title={name ? t("referrals.claim.from", { name }) : t("referrals.claim.fromFriend")}
                    value={t("referrals.claim.month")}
                />
            </SettingsCard>
            <ClaimActions code={code} name={name} />
            <ProRows />
        </InvitationPage>
    );
}

function ProRows() {
    const t = useTranslation();
    return (
        <Animated.View className="pt-3" layout={MAKE_ROOM}>
            <SettingsCard title={t("pro.also.gives")}>
                {PRO_ROWS.map((row) => {
                    const title = t(`pro.also.${row}`);
                    const detail = t(`pro.also.${row}.detail`, { count: FREE_COUNT[row] });
                    return (
                        <View accessibilityLabel={`${title}. ${detail}`} accessible key={row}>
                            <LinkRow detail={detail} title={title} value={UNLIMITED} />
                        </View>
                    );
                })}
            </SettingsCard>
        </Animated.View>
    );
}

function ClaimActions({ code, name }: { code: string; name: string | null }) {
    const t = useTranslation();
    const [paid] = useState(() => referralsEarnOnPayment(Date.now()));
    let shared = paid
        ? t("referrals.claim.sharedFriendPaid")
        : t("referrals.claim.sharedFriend", { days: REFERRAL_DAYS_TO_EARN });
    if (name) {
        shared = paid
            ? t("referrals.claim.sharedPaid", { name })
            : t("referrals.claim.shared", { days: REFERRAL_DAYS_TO_EARN, name });
    }
    const navigation = useNavigation();
    const router = useRouter();
    const leave = useLeave();
    const haptics = useHaptics();
    const { accountId } = useAuthSession();
    const [claiming, setClaiming] = useState(false);
    const [refusal, setRefusal] = useState<Exclude<ClaimOutcome, "claimed"> | null>(null);
    const busy = useLongWait(claiming);
    const claim = useAtomAction(
        claimInviteCommand,
        {
            onSettled: () => setClaiming(false),
            onSuccess: (outcome) => {
                if (!navigation.isFocused()) {
                    announceClaim(outcome);
                    return;
                }
                if (outcome === "claimed") {
                    haptics("success");
                    confirmClaimOnAccount();
                    router.dismissTo("/settings/account");
                    return;
                }
                haptics("error");
                setRefusal(outcome);
            },
        },
        SILENT
    );
    const signedIn = accountId !== null;
    useFocusEffect(() => {
        if (!signedIn) {
            cancelPendingClaim();
        }
    });

    return (
        <>
            <View className="gap-2.5 px-1 pt-1.5 pb-3.5">
                <Text className="text-caption text-foreground">
                    {signedIn ? t("referrals.claim.startsNow") : t("referrals.claim.startsAtSignIn")}
                </Text>
                <Text className="text-footnote text-muted">{shared}</Text>
            </View>
            <InlineFailure message={refusal === null ? null : t(REFUSAL_COPY[refusal])} />
            <Animated.View className="gap-2.5" layout={MAKE_ROOM}>
                <StepCta
                    busy={busy}
                    busyLabel={t("referrals.claim.claiming")}
                    disabled={claiming}
                    label={signedIn ? t("referrals.claim.claim") : t("referrals.claim.signIn")}
                    onPress={() => {
                        if (!signedIn) {
                            claimOnceSignedIn(code);
                            router.push("/settings/account");
                            return;
                        }
                        setRefusal(null);
                        setClaiming(true);
                        claim(code);
                    }}
                />
                <Button
                    className="rounded-full"
                    fullWidth
                    onPress={() => {
                        cancelPendingClaim();
                        leave();
                    }}
                    variant="secondary"
                >
                    {t("referrals.claim.notNow")}
                </Button>
            </Animated.View>
        </>
    );
}
