import { useAtomValue } from "@effect/atom-react/Hooks";
import {
    formatReferralCode,
    normalizeReferralCode,
    REFERRAL_DAYS_TO_EARN,
    REFERRAL_YEARLY_CAP,
    referralLink,
    referralsEarnOnPayment,
} from "@outlayr/money/contract";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useRouter } from "expo-router";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { Button } from "panelui-native/components/button";
import { use, useRef, useState } from "react";
import type { ReactNode } from "react";
import { KeyboardAvoidingView, Platform, Pressable, Share, TextInput as NativeTextInput, View } from "react-native";
import type { ScrollViewInstance, ViewInstance } from "react-native";
import Animated, { FadeIn, LinearTransition } from "react-native-reanimated";

import { InlineFailure } from "@/components/form/inline-failure";
import { LinkRow } from "@/components/list/list-row";
import { RowShell } from "@/components/list/row-shell";
import { AreaPicture } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { SettingsCard } from "@/components/settings/settings-card";
import { Text, TextInput } from "@/components/text";
import { cn } from "@/components/tw";
import { formatSentenceDate } from "@/domain/dates";
import { monthsEarned } from "@/domain/referrals";
import type { ReferredFriend } from "@/domain/referrals";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useReferralOverview } from "@/hooks/use-referral-overview";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import { inviteCodeAtom } from "@/lib/referrals";
import { EASE_OUT } from "@/theme/motion";
import { useColors } from "@/theme/use-colors";

import { AccountOri } from "./account-ori";

const LINK_CLASS = Platform.OS === "android" ? "text-m3-primary" : "text-tint";
const APPEAR = FadeIn.duration(180);
const MAKE_ROOM = LinearTransition.duration(220).easing(EASE_OUT);
const KEYBOARD_GAP = 12;
const NO_CODE = "···· ····";

export function InviteFriends() {
    const { accountId } = useAuthSession();
    return accountId === null ? <InvitePage /> : <InviteView accountId={accountId} />;
}

function InvitePage({ children }: { children?: ReactNode }) {
    const t = useTranslation();
    const headerHeight = use(HeaderHeightContext) ?? 0;
    const frame = useRef<ViewInstance>(null);
    const scroller = useRef<ScrollViewInstance>(null);
    const body = useRef<ViewInstance>(null);

    // The code form ends the page, where the keyboard covers it if the text runs long. Not `scrollToEnd`: while the
    // frame shrinks, iOS still measures the old one and stops short.
    const revealForm = () => {
        if (!NativeTextInput.State.currentlyFocusedInput()) {
            return;
        }
        frame.current?.measureInWindow((_x, frameTop, _width, frameHeight) => {
            body.current?.measureInWindow((_bodyX, bodyTop, _bodyWidth, bodyHeight) => {
                const hidden = bodyTop + bodyHeight + KEYBOARD_GAP - (frameTop + frameHeight);
                if (hidden > 0) {
                    scroller.current?.getInnerViewRef()?.measureInWindow((_contentX, contentTop) => {
                        scroller.current?.scrollTo({ y: frameTop - contentTop + hidden });
                    });
                }
            });
        });
    };

    return (
        <KeyboardAvoidingView
            behavior="padding"
            className="flex-1"
            // Android's page starts below the app bar, iOS's runs up under it.
            keyboardVerticalOffset={Platform.OS === "android" ? headerHeight : 0}
        >
            <View className="flex-1" onLayout={revealForm} ref={frame}>
                <AreaPage
                    area="account"
                    header={<AreaPicture art={<AccountOri size="medium" />} title={t("referrals.headline")} />}
                    keyboardShouldPersistTaps="handled"
                    scrollRef={scroller}
                    title={t("referrals.title")}
                >
                    <View onLayout={revealForm} ref={body}>
                        {children}
                    </View>
                </AreaPage>
            </View>
        </KeyboardAvoidingView>
    );
}

function InviteView({ accountId }: { accountId: string }) {
    const t = useTranslation();
    const overview = useReferralOverview();
    const ensured = useAtomValue(inviteCodeAtom(accountId));
    const code = overview?.code ?? (AsyncResult.isSuccess(ensured) ? ensured.value : null);
    const friends = overview?.friends ?? [];
    const earned = monthsEarned(friends);
    const [paid] = useState(() => referralsEarnOnPayment(Date.now()));

    return (
        <InvitePage>
            <InviteCode code={code} />
            {friends.length > 0 ? (
                <Animated.View entering={APPEAR}>
                    <SettingsCard
                        accessory={
                            earned > 0 ? (
                                <Text className={cn("text-caption font-sans-bold", LINK_CLASS)}>
                                    {t("referrals.earned", { count: earned })}
                                </Text>
                            ) : undefined
                        }
                        title={t("referrals.friends")}
                    >
                        {friends.map((friend) => (
                            <FriendRow friend={friend} key={friend.id} paid={paid} />
                        ))}
                    </SettingsCard>
                </Animated.View>
            ) : null}
            <Animated.View layout={MAKE_ROOM}>
                <Text className="text-caption text-foreground px-1 pt-1.5 pb-3">
                    {paid
                        ? t("referrals.footnotePaid", { cap: REFERRAL_YEARLY_CAP })
                        : t("referrals.footnote", { cap: REFERRAL_YEARLY_CAP, days: REFERRAL_DAYS_TO_EARN })}
                </Text>
                {overview?.canRedeem ? <EnterCode /> : null}
            </Animated.View>
        </InvitePage>
    );
}

function InviteCode({ code }: { code: string | null }) {
    const t = useTranslation();
    const { language } = useLanguage();
    const shown = code === null ? null : formatReferralCode(code);
    const link = code === null ? null : referralLink(code, language);
    return (
        <>
            <SettingsCard>
                <View className="py-2.5">
                    <Text
                        accessibilityLabel={shown === null ? undefined : t("referrals.code.a11y", { code: shown })}
                        className={cn(
                            "font-sans-semibold text-[19px] tracking-[2px]",
                            shown === null ? "text-muted" : "text-foreground"
                        )}
                        selectable={shown !== null}
                    >
                        {shown ?? NO_CODE}
                    </Text>
                    <Text className="text-footnote text-muted" selectable={link !== null}>
                        {link ?? " "}
                    </Text>
                </View>
            </SettingsCard>
            <Button
                className="mb-2.5 rounded-full"
                disabled={code === null}
                fullWidth
                onPress={() => {
                    if (shown !== null && link !== null) {
                        void Share.share({
                            message: t("referrals.share.message", { code: shown, link: `https://${link}` }),
                        });
                    }
                }}
                variant="primary"
            >
                {t("referrals.share")}
            </Button>
        </>
    );
}

function FriendRow({ friend, paid }: { friend: ReferredFriend; paid: boolean }) {
    const t = useTranslation();
    const { language } = useLanguage();
    const name = friend.name ?? t("referrals.friend.unnamed");
    const caption = (() => {
        if (friend.rewardedAt !== null) {
            const date = formatSentenceDate(new Date(friend.rewardedAt), language);
            return referralsEarnOnPayment(friend.rewardedAt)
                ? t("referrals.friend.bought", { date })
                : t("referrals.friend.done", { date, days: REFERRAL_DAYS_TO_EARN });
        }
        if (!paid) {
            return t("referrals.friend.logged", { days: friend.daysLogged, total: REFERRAL_DAYS_TO_EARN });
        }
        return friend.status === "counting" ? t("referrals.friend.waiting") : undefined;
    })();
    const trailing = {
        capped: t("referrals.friend.capped"),
        counting: t("referrals.friend.pending"),
        lifetime: t("referrals.friend.lifetime"),
        rewarded: t("referrals.friend.month"),
    }[friend.status];
    return (
        <Animated.View
            accessibilityLabel={[name, caption, trailing].filter(Boolean).join(". ")}
            accessible
            entering={APPEAR}
            layout={MAKE_ROOM}
        >
            <LinkRow
                detail={caption}
                icon="UserCircle"
                tint={friend.status === "rewarded" ? "green" : "blue"}
                title={name}
                value={trailing}
            />
        </Animated.View>
    );
}

function EnterCode() {
    const t = useTranslation();
    const [open, setOpen] = useState(false);
    return open ? (
        <CodeForm />
    ) : (
        <Pressable
            accessibilityRole="button"
            className="min-h-11 justify-center self-start px-1 active:opacity-60"
            onPress={() => setOpen(true)}
        >
            <Text className={cn("text-subtitle font-sans-bold", LINK_CLASS)}>{t("referrals.code.enter")}</Text>
        </Pressable>
    );
}

function CodeForm() {
    const t = useTranslation();
    const router = useRouter();
    const colors = useColors();
    const largeText = useAccessibilityTextSize();
    const [typed, setTyped] = useState("");
    const [wrong, setWrong] = useState(false);

    const go = () => {
        const code = normalizeReferralCode(typed);
        setWrong(code === null);
        if (code !== null) {
            router.push(`/i/${code}`);
        }
    };

    const input = (
        <TextInput
            accessibilityLabel={t("referrals.code.placeholder")}
            autoCapitalize="characters"
            autoCorrect={false}
            autoFocus
            // Subtitle's size without its line height, which drops the text below the label on iOS.
            className={cn(
                "font-sans-semibold text-foreground min-h-11 p-0 text-[15px]",
                largeText ? "w-full" : "flex-1 text-right"
            )}
            onChangeText={(text) => {
                // Only as it grows: put back while deleting, the space could never be deleted.
                const code = text.length > typed.length ? normalizeReferralCode(text) : null;
                setTyped(code === null ? text : formatReferralCode(code));
                setWrong(false);
            }}
            onSubmitEditing={go}
            placeholder={NO_CODE}
            placeholderTextColor={colors.muted}
            returnKeyType="go"
            selectionColor={colors.tint}
            value={typed}
        />
    );

    return (
        <Animated.View entering={APPEAR}>
            <SettingsCard title={t("referrals.code.enter")}>
                <RowShell below={largeText ? input : undefined} title={t("referrals.code.placeholder")}>
                    {largeText ? null : input}
                </RowShell>
            </SettingsCard>
            <InlineFailure message={wrong ? t("referrals.code.wrong") : null} />
            <Animated.View layout={MAKE_ROOM}>
                <Button
                    className="rounded-full"
                    disabled={typed.trim() === ""}
                    fullWidth
                    onPress={go}
                    variant="secondary"
                >
                    {t("common.continue")}
                </Button>
            </Animated.View>
        </Animated.View>
    );
}
