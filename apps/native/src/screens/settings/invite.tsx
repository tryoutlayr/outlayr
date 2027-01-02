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
import { useNavigation } from "expo-router";
import { Button } from "panelui-native/components/button";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { Platform, Pressable, Share, View } from "react-native";
import type { ScrollViewInstance, ViewInstance } from "react-native";
import Animated, {
    FadeIn,
    LinearTransition,
    useAnimatedStyle,
    useSharedValue,
    withDelay,
    withTiming,
} from "react-native-reanimated";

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
import { useKeyboardEvent } from "@/hooks/use-keyboard-height";
import { useReferralOverview } from "@/hooks/use-referral-overview";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import { inviteCodeAtom } from "@/lib/referrals";
import { usePageRouter } from "@/navigation/page-router";
import { EASE_OUT } from "@/theme/motion";
import { useColors } from "@/theme/use-colors";

import { AccountOri } from "./account-ori";

const LINK_CLASS = Platform.OS === "android" ? "text-m3-primary" : "text-tint";
const APPEAR = FadeIn.duration(180);
const MAKE_ROOM = LinearTransition.duration(220).easing(EASE_OUT);
const KEYBOARD_GAP = 12;
/** Longer than either platform's own animated scroll. */
const SCROLL_BACK_MS = 400;
const NO_CODE = "···· ····";

export function InviteFriends() {
    const { accountId } = useAuthSession();
    return accountId === null ? <InvitePage /> : <InviteView accountId={accountId} />;
}

function InvitePage({ children }: { children?: ReactNode }) {
    const t = useTranslation();
    const navigation = useNavigation();
    const scroller = useRef<ScrollViewInstance>(null);
    const body = useRef<ViewInstance>(null);
    const keyboardTop = useRef<number | null>(null);
    const restedAt = useRef<number | null>(null);
    const room = useSharedValue(0);
    const roomStyle = useAnimatedStyle(() => ({ height: room.get() }));

    const withOffset = (use: (offset: number, scroll: ScrollViewInstance) => void) => {
        const scroll = scroller.current;
        scroll?.measureInWindow((_x, top) => {
            scroll.getInnerViewRef()?.measureInWindow((_contentX, contentTop) => use(top - contentTop, scroll));
        });
    };

    // Room at the end of the page, not `KeyboardAvoidingView`: that one cuts the page off where the keyboard will be
    // before it gets there, and snaps the page back after it has gone.
    useKeyboardEvent(Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow", ({ endCoordinates }) => {
        if (navigation.isFocused()) {
            keyboardTop.current = endCoordinates.screenY;
            room.set(endCoordinates.height);
        }
    });
    useKeyboardEvent(Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide", () => {
        const rest = restedAt.current;
        keyboardTop.current = null;
        restedAt.current = null;
        if (rest !== null) {
            withOffset((offset, scroll) => scroll.scrollTo({ y: Math.min(offset, rest) }));
        }
        // Gone only once the page has scrolled back, or the page would snap to its new end.
        room.set(withDelay(SCROLL_BACK_MS, withTiming(0, { duration: 0 })));
    });

    // The code form ends the page, so its button is the last thing to clear the keyboard.
    const revealForm = () => {
        const top = keyboardTop.current;
        if (top === null) {
            return;
        }
        body.current?.measureInWindow((_x, bodyTop, _width, bodyHeight) => {
            const hidden = bodyTop + bodyHeight + KEYBOARD_GAP - top;
            if (hidden > 0) {
                withOffset((offset, scroll) => {
                    if (restedAt.current === null) {
                        restedAt.current = offset;
                    }
                    scroll.scrollTo({ y: offset + hidden });
                });
            }
        });
    };

    return (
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
            <Animated.View onLayout={revealForm} style={roomStyle} />
        </AreaPage>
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
    const router = usePageRouter();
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
