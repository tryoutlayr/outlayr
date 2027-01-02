import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import PlusSignIcon from "@hugeicons-pro/core-stroke-rounded/PlusSignIcon";
import Tick02Icon from "@hugeicons-pro/core-stroke-rounded/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Image } from "expo-image";
import { Stack, useLocalSearchParams } from "expo-router";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { Button } from "panelui-native/components/button";
import { useContext, useRef, useState } from "react";
import type { ComponentType } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import type { ImageRequireSource, ScrollViewInstance } from "react-native";
import Animated, {
    cubicBezier,
    Easing,
    FadeIn,
    FadeOut,
    LayoutAnimationConfig,
    LinearTransition,
    ReduceMotion,
    useReducedMotion,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import boundFrame from "@/assets/images/recipe/bound.jpg";
import pickerFrame from "@/assets/images/recipe/picker.jpg";
import triggersFrame from "@/assets/images/recipe/triggers.jpg";
import { CloseToolbar } from "@/components/close-toolbar";
import { LinkRow } from "@/components/list/list-row";
import { RowShell } from "@/components/list/row-shell";
import { ConnectionLogo } from "@/components/settings/connection-logo";
import type { ConnectionLogoId } from "@/components/settings/connection-logo";
import { CONNECTION_ROW_LOGO } from "@/components/settings/connection-row";
import { SegmentedControl } from "@/components/settings/segmented-control";
import { SettingsCard } from "@/components/settings/settings-card";
import { SheetHeader } from "@/components/sheet-header";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useDatabase } from "@/contexts/local-data-context";
import { useGlobalCurrency } from "@/data/app-meta";
import { formatAmount } from "@/domain/money";
import {
    LARGEST_TITLE_FONT_SCALE,
    useAccessibilityTextSize,
    useTitleLineHeight,
} from "@/hooks/use-accessibility-text-size";
import { useBankTexts } from "@/hooks/use-bank-texts";
import type { TranslationKey } from "@/i18n/catalog";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useAppForeground } from "@/lib/app-state";
import type { AutologSurface } from "@/lib/autolog-events";
import { useOnChange } from "@/lib/lifecycle";
import { openListenerAccess, usePurchaseListener } from "@/lib/use-purchase-listener";
import { TRIGGERS_IN_SHORTCUTS, WALLET_SHORTCUT_URL } from "@/lib/wallet-shortcut";
import { usePageRouter } from "@/navigation/page-router";
import { useScreenSize } from "@/navigation/screen-frame";
import { useAreaColors } from "@/theme/use-area-colors";
import { useColors } from "@/theme/use-colors";

import { notificationChapters, textChapters } from "./notification-chapters";
import { openShortcuts, useWalletGuideLaunch } from "./use-wallet-guide-launch";

const CURVE = [0.23, 1, 0.32, 1] as const;
const SLIDE_EASING = cubicBezier(...CURVE);
const ACTION_EASING = Easing.bezier(...CURVE).factory();
const ACTION_LAYOUT = LinearTransition.duration(280).easing(ACTION_EASING).reduceMotion(ReduceMotion.System);
/** On iPhone, as large as the largest body text, so a long German word still fits on one line. */
const STEP_TITLE_SCALE = 2.4;
const STEP_IN = FadeIn.delay(80).duration(200).reduceMotion(ReduceMotion.System);
const STEP_OUT = FadeOut.duration(120).reduceMotion(ReduceMotion.System);

export interface GuideFrame {
    source: ImageRequireSource;
    top: number;
    height: number;
}

export interface GuideChapter {
    visual: GuideFrame | ComponentType;
    direction: TranslationKey;
    label: TranslationKey;
    title: TranslationKey;
}

interface GuidePathConfig {
    readonly chapters: readonly [GuideChapter, GuideChapter, GuideChapter];
    readonly title: TranslationKey;
}

// The highlighted rows are measured in the original 332 × 720 captures.
const WALLET_TRIGGER = { source: triggersFrame, top: 156, height: 46 };
const OUTLAYR_ACTION = { source: pickerFrame, top: 360, height: 42 };
const WALLET_FIELDS = { source: boundFrame, top: 337, height: 101 };
const TAP_X = 264;

const SAMPLE_AMOUNT = 12;

const CHAPTERS = {
    linked: {
        chapters: [
            {
                visual: AddWallet,
                direction: "settings.wallet.guide.linkedAddDirection",
                label: "settings.wallet.guide.shortcut",
                title: "settings.wallet.guide.linkedAddTitle",
            },
            {
                visual: EnableWallet,
                direction: "settings.wallet.guide.linkedEnableDirection",
                label: "settings.wallet.guide.enable",
                title: "settings.wallet.guide.linkedEnableTitle",
            },
            {
                visual: CheckPurchase,
                direction: "settings.wallet.guide.linkedCheckDirection",
                label: "settings.wallet.guide.try",
                title: "settings.wallet.guide.linkedCheckTitle",
            },
        ],
        title: "settings.wallet.guide.title",
    },
    bank: {
        chapters: [
            {
                visual: AddBank,
                direction: "settings.wallet.guide.bankAddDirection",
                label: "settings.wallet.guide.shortcut",
                title: "settings.wallet.guide.linkedAddTitle",
            },
            {
                visual: PickApps,
                direction: "settings.wallet.guide.bankPickDirection",
                label: "settings.wallet.guide.apps",
                title: "settings.wallet.guide.bankPickTitle",
            },
            {
                visual: EnableBank,
                direction: "settings.wallet.guide.bankEnableDirection",
                label: "settings.wallet.guide.enable",
                title: "settings.wallet.guide.bankEnableTitle",
            },
        ],
        title: "settings.wallet.guide.bankTitle",
    },
    manual27: {
        chapters: [
            {
                direction: "settings.wallet.guide.v27WalletDirection",
                visual: WALLET_TRIGGER,
                label: "settings.wallet.guide.wallet",
                title: "settings.wallet.guide.v27WalletTitle",
            },
            {
                direction: "settings.wallet.guide.v27ActionDirection",
                visual: OUTLAYR_ACTION,
                label: "settings.wallet.guide.action",
                title: "settings.wallet.guide.v27ActionTitle",
            },
            {
                direction: "settings.wallet.guide.v27FieldsDirection",
                visual: WALLET_FIELDS,
                label: "settings.wallet.guide.fields",
                title: "settings.wallet.guide.fieldsTitle",
            },
        ],
        title: "settings.wallet.guide.title",
    },
    manualLegacy: {
        chapters: [
            {
                visual: LegacyControl,
                direction: "settings.wallet.guide.legacyWalletDirection",
                label: "settings.wallet.guide.wallet",
                title: "settings.wallet.guide.legacyWalletTitle",
            },
            {
                direction: "settings.wallet.guide.legacyActionDirection",
                visual: OUTLAYR_ACTION,
                label: "settings.wallet.guide.action",
                title: "settings.wallet.guide.legacyActionTitle",
            },
            {
                direction: "settings.wallet.guide.legacyFieldsDirection",
                visual: WALLET_FIELDS,
                label: "settings.wallet.guide.fields",
                title: "settings.wallet.guide.fieldsTitle",
            },
        ],
        title: "settings.wallet.guide.title",
    },
    android: {
        chapters: notificationChapters,
        title: "settings.wallet.guide.androidTitle",
    },
    texts: {
        chapters: textChapters,
        title: "settings.wallet.guide.textsTitle",
    },
} satisfies Record<string, GuidePathConfig>;

export type WalletGuidePath = keyof typeof CHAPTERS;

export const HAS_SHARED_SHORTCUT = WALLET_SHORTCUT_URL != null && TRIGGERS_IN_SHORTCUTS;

/** iOS 27 installs the shared link's automation whole; older versions build it inside Shortcuts. */
export function resolveWalletGuidePath(shared: boolean): WalletGuidePath {
    if (shared) {
        return "linked";
    }
    if (TRIGGERS_IN_SHORTCUTS) {
        return "manual27";
    }
    return "manualLegacy";
}

function guidePath(requested: string | undefined, canUseTexts: boolean): WalletGuidePath {
    if (Platform.OS === "android") {
        return requested === "texts" && canUseTexts ? "texts" : "android";
    }
    if (requested === "bank" && TRIGGERS_IN_SHORTCUTS) {
        return "bank";
    }
    return resolveWalletGuidePath(HAS_SHARED_SHORTCUT && requested !== "manual27");
}

export function WalletGuide({ surface }: { surface: AutologSurface }) {
    const router = usePageRouter();
    const params = useLocalSearchParams<{ path?: string }>();
    const t = useTranslation();
    const insets = useSafeAreaInsets();
    const headerHeight = useContext(HeaderHeightContext) ?? 0;
    const scroll = useRef<ScrollViewInstance>(null);
    const bankTexts = useBankTexts();
    const path = guidePath(params.path, bankTexts !== null);
    const { getShortcut, getBankShortcut, openBankStep } = useWalletGuideLaunch(surface);
    const onGetShortcut = path === "bank" ? getBankShortcut : getShortcut;
    const onOpenShortcuts = path === "bank" ? openBankStep : openShortcuts;
    const [index, setIndex] = useState(0);
    const awaitingReturn = useRef(false);
    const awaitingGrant = useRef(false);
    const [listener] = usePurchaseListener();
    const foreground = useAppForeground();
    const { height, width } = useScreenSize();
    const { ink } = useAreaColors("automation");
    // Pinned buttons this large would leave no room for the step they belong to.
    const large = useAccessibilityTextSize();
    const androidTitleLine = useTitleLineHeight(25);
    const bottom = insets.bottom + 16;
    const { chapters, title } = CHAPTERS[path];
    const chapter = chapters[index] ?? chapters[0];
    const visualHeight = Math.round(Math.min(width * 0.56, Math.max(160, height * 0.32), 228));
    const android = path === "android" || path === "texts";
    // In Settings, only the individual sender switches should enable logging from Messages.
    const enableTexts = path === "texts" && surface === "onboarding";
    const granted = enableTexts ? bankTexts?.done === true : listener.enabled;

    useOnChange([index], () => {
        scroll.current?.scrollTo({ animated: false, y: 0 });
    });
    const installing = (path === "linked" || path === "bank") && index === 0;
    const last = index === chapters.length - 1;

    // Shortcuts reports a successful handoff even if the user cancels installation.
    useOnChange([foreground], ([next], [previous]) => {
        if (next && !previous && awaitingReturn.current) {
            awaitingReturn.current = false;
            setIndex((current) => (current === 0 ? 1 : current));
        }
    });

    // Android returns from Settings with either grant or denial; only the grant moves the guide on.
    useOnChange([granted], ([next]) => {
        if (android && next && awaitingGrant.current) {
            awaitingGrant.current = false;
            setIndex((current) => (current === 0 ? 1 : current));
        }
    });

    let actionLabel: TranslationKey = "common.next";
    if (installing) {
        actionLabel = "settings.wallet.guide.addShortcut";
    } else if (android && index === 0 && !granted) {
        actionLabel = enableTexts && listener.enabled ? "onboarding.bankTexts.action" : "settings.wallet.allowAccess";
    } else if (last) {
        actionLabel = "common.done";
    }

    const advance = () => {
        if (android && index === 0) {
            if (granted) {
                setIndex(1);
                return;
            }
            awaitingGrant.current = true;
            if (enableTexts) {
                bankTexts?.onSetUp();
            } else {
                openListenerAccess({ surface, trigger: "notification_access" });
            }
            return;
        }
        if (installing) {
            onGetShortcut(() => {
                awaitingReturn.current = true;
            });
        } else if (last) {
            router.back();
        } else {
            setIndex(index + 1);
        }
    };

    const goTo = (position: number) => {
        awaitingReturn.current = false;
        awaitingGrant.current = false;
        setIndex(position);
    };

    const actions = (
        <>
            <Animated.View className="pt-3" layout={ACTION_LAYOUT}>
                <GuideButton label={t(actionLabel)} onPress={advance} variant="primary" />
            </Animated.View>
            {android || installing ? null : (
                <Animated.View className="pt-2" entering={STEP_IN} exiting={STEP_OUT}>
                    <GuideButton
                        label={t("settings.wallet.open")}
                        onPress={() => onOpenShortcuts(index)}
                        variant="secondary"
                    />
                </Animated.View>
            )}
        </>
    );

    return (
        <View
            className="ios:bg-background flex-1"
            style={{ paddingBottom: large ? 0 : bottom, paddingTop: android ? 0 : headerHeight }}
        >
            {android ? (
                <SheetHeader title={t(title)} />
            ) : (
                <>
                    <Stack.Screen.Title>{t(title)}</Stack.Screen.Title>
                    <CloseToolbar placement="right" />
                </>
            )}
            {android ? (
                <View className="flex-row gap-1 px-5 pt-1">
                    {chapters.map((item, position) => (
                        <Segment
                            current={position === index}
                            key={item.title}
                            label={t(item.label)}
                            onPress={() => goTo(position)}
                            reached={position <= index}
                        />
                    ))}
                </View>
            ) : (
                <View className="px-5 pt-1">
                    <SegmentedControl
                        onChange={goTo}
                        options={chapters.map((item, position) => ({ label: t(item.label), value: position }))}
                        value={index}
                    />
                </View>
            )}

            <ScrollView
                ref={scroll}
                contentInsetAdjustmentBehavior="never"
                nestedScrollEnabled
                contentContainerStyle={{
                    flexGrow: 1,
                    paddingBottom: large ? bottom : 8,
                    paddingHorizontal: 20,
                    paddingTop: 12,
                }}
                showsVerticalScrollIndicator={false}
                style={{ flex: 1 }}
            >
                {android ? (
                    <>
                        <GuideVisual chapters={chapters} height={visualHeight} index={index} />
                        <Animated.View className="gap-1.5 px-1 pt-5" layout={ACTION_LAYOUT}>
                            <Text
                                android_hyphenationFrequency="normal"
                                className="text-foreground font-sans-semibold text-[20px]"
                                maxFontSizeMultiplier={LARGEST_TITLE_FONT_SCALE}
                                style={{ lineHeight: androidTitleLine }}
                            >
                                {t(chapter.title)}
                            </Text>
                            <Text className="text-foreground text-body leading-snug">{t(chapter.direction)}</Text>
                        </Animated.View>
                    </>
                ) : (
                    <LayoutAnimationConfig skipEntering>
                        <Animated.View
                            className="gap-1.5 pt-3"
                            entering={STEP_IN}
                            exiting={STEP_OUT}
                            key={chapter.title}
                        >
                            <Text className="text-footnote font-sans-bold px-1" style={{ color: ink }}>
                                {t("settings.bankEmails.stepOf", { step: index + 1, total: chapters.length })}
                            </Text>
                            <Text
                                accessibilityRole="header"
                                className="text-foreground text-title font-sans-bold px-1 leading-tight"
                                maxFontSizeMultiplier={STEP_TITLE_SCALE}
                            >
                                {t(chapter.title)}
                            </Text>
                            <Text className="text-foreground text-body px-1 leading-snug">{t(chapter.direction)}</Text>
                            <StepPicture height={visualHeight} visual={chapter.visual} width={width - 40} />
                        </Animated.View>
                    </LayoutAnimationConfig>
                )}
                {large ? <View className="mt-auto pt-3">{actions}</View> : null}
            </ScrollView>

            {large ? null : <View className="px-5">{actions}</View>}
        </View>
    );
}

function GuideButton({
    label,
    onPress,
    variant,
}: {
    label: string;
    onPress: () => void;
    variant: "primary" | "secondary";
}) {
    return (
        <Button className="rounded-full" fullWidth onPress={onPress} size="lg" variant={variant}>
            <Text
                android_hyphenationFrequency="normal"
                className={cn(
                    "text-center text-[18px] font-medium",
                    variant === "primary" ? "text-primary-foreground" : "text-secondary-foreground"
                )}
                maxFontSizeMultiplier={LARGEST_TITLE_FONT_SCALE}
            >
                {label}
            </Text>
        </Button>
    );
}

function Segment({
    label,
    current,
    reached,
    onPress,
}: {
    label: string;
    current: boolean;
    reached: boolean;
    onPress: () => void;
}) {
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: current }}
            className="min-h-11 flex-1 justify-start pt-2 active:opacity-60"
            onPress={onPress}
        >
            <View className={cn("h-[3px] rounded-full", reached ? "bg-tint" : "bg-border")} />
            <Text
                className={cn(
                    "text-subtitle pt-1.5 text-center",
                    reached ? "text-tint font-sans-semibold" : "text-muted"
                )}
                numberOfLines={1}
            >
                {label}
            </Text>
        </Pressable>
    );
}

function GuideVisual({
    chapters,
    height,
    index,
}: {
    chapters: readonly GuideChapter[];
    height: number;
    index: number;
}) {
    const reduced = useReducedMotion();
    const [width, setWidth] = useState(0);
    const { ground } = useAreaColors("automation");

    // Keep earlier frames underneath so Back uncovers them and rapid taps can reverse a slide in place.
    return (
        <View
            accessibilityElementsHidden
            className="overflow-hidden rounded-[20px]"
            importantForAccessibility="no-hide-descendants"
            onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
            pointerEvents="none"
            style={{ alignSelf: "center", height, maxWidth: 440, width: "100%" }}
        >
            {chapters.map(({ title, visual: Visual }, position) => (
                <Animated.View
                    key={title}
                    style={[
                        StyleSheet.absoluteFill,
                        {
                            backgroundColor: ground,
                            transform: [{ translateX: position > index ? "100%" : "0%" }],
                            transitionDuration: reduced ? 0 : 350,
                            transitionProperty: "transform",
                            transitionTimingFunction: SLIDE_EASING,
                        },
                    ]}
                >
                    {"source" in Visual ? <FrameShot frame={Visual} height={height} width={width} /> : <Visual />}
                </Animated.View>
            ))}
        </View>
    );
}

function FrameShot({ frame, height, width }: { frame: GuideFrame; height: number; width: number }) {
    const colors = useColors();
    const scale = width / 332;
    const ringHeight = frame.height * scale;
    // Keep the bottom edge of Shortcuts visible when Add Shortcut sits below the centre of the crop.
    const imageHeight = 720 * scale;
    const top = Math.max(height - imageHeight, (height - ringHeight) / 2 - frame.top * scale);
    const ringTop = top + frame.top * scale;
    return (
        <>
            <Image
                source={frame.source}
                style={{ height: imageHeight, position: "absolute", top, width }}
                transition={0}
            />
            <View
                className="absolute justify-center rounded-2xl border-2"
                style={{
                    borderColor: colors.tint,
                    height: ringHeight,
                    left: 12 * scale,
                    right: 12 * scale,
                    top: ringTop,
                }}
            >
                <View
                    className="bg-tint absolute h-6 w-6 items-center justify-center rounded-full"
                    style={{ left: (TAP_X - 12) * scale - 12 }}
                >
                    <View className="h-2.5 w-2.5 rounded-full bg-white" />
                </View>
            </View>
        </>
    );
}

/** What the step looks like in Shortcuts, under its words. */
function StepPicture({
    height,
    visual: Visual,
    width,
}: {
    height: number;
    visual: GuideChapter["visual"];
    width: number;
}) {
    return (
        <View
            accessibilityElementsHidden
            className="pt-3"
            importantForAccessibility="no-hide-descendants"
            pointerEvents="none"
        >
            {"source" in Visual ? (
                <View className="overflow-hidden rounded-[20px]" style={{ borderCurve: "continuous", height }}>
                    <FrameShot frame={Visual} height={height} width={width} />
                </View>
            ) : (
                <Visual />
            )}
        </View>
    );
}

function AddShortcut({ logo, name }: { logo: ConnectionLogoId; name: string }) {
    const t = useTranslation();
    return (
        <SettingsCard>
            <LinkRow leading={<ConnectionLogo id={logo} size={CONNECTION_ROW_LOGO} />} title={name} />
            <View className="border-separator min-h-12 justify-center border-t">
                <Text className="text-subtitle text-tint font-sans-semibold">
                    {t("settings.wallet.guide.addShortcut")}
                </Text>
            </View>
        </SettingsCard>
    );
}

function EnableShortcut({ name }: { name: string }) {
    const t = useTranslation();
    return (
        <SettingsCard>
            <RowShell detail={t("settings.wallet.guide.automationTab")} title={name}>
                <View className="bg-tint h-[31px] w-[51px] justify-center rounded-full px-[2px]">
                    <View className="ml-auto h-[27px] w-[27px] rounded-full bg-white" />
                </View>
            </RowShell>
        </SettingsCard>
    );
}

function AddWallet() {
    return <AddShortcut logo="applePay" name={useTranslation()("settings.wallet.shortcutName")} />;
}

function EnableWallet() {
    return <EnableShortcut name={useTranslation()("settings.wallet.shortcutName")} />;
}

function AddBank() {
    return <AddShortcut logo="bankNotifications" name={useTranslation()("settings.wallet.bankShortcutName")} />;
}

function EnableBank() {
    return <EnableShortcut name={useTranslation()("settings.wallet.bankShortcutName")} />;
}

function CheckPurchase() {
    const t = useTranslation();
    const { language } = useLanguage();
    const code = useGlobalCurrency(useDatabase());
    return (
        <SettingsCard title={t("settings.wallet.lastSection")}>
            <LinkRow
                leading={<ConnectionLogo id="applePay" size={CONNECTION_ROW_LOGO} />}
                title={t("settings.wallet.guide.purchase")}
                value={`\u2212${formatAmount(SAMPLE_AMOUNT, code, true, language)}`}
            />
        </SettingsCard>
    );
}

function PickApps() {
    const colors = useColors();
    return (
        <SettingsCard>
            <RowShell leading={<ConnectionLogo id="citi" size={CONNECTION_ROW_LOGO} />} title="App">
                <View className="flex-row items-center gap-1.5">
                    <Text className="text-subtitle text-muted">Citi</Text>
                    <HugeiconsIcon color={colors.subtle} icon={ArrowRight01Icon} size={16} strokeWidth={2.2} />
                </View>
            </RowShell>
            <RowShell leading={<ConnectionLogo id="mercadoPago" size={CONNECTION_ROW_LOGO} />} title="Mercado Pago">
                <HugeiconsIcon color={colors.tint} icon={Tick02Icon} size={20} strokeWidth={2.4} />
            </RowShell>
        </SettingsCard>
    );
}

function LegacyControl() {
    const t = useTranslation();
    const colors = useColors();
    return (
        <SettingsCard>
            <RowShell title={t("settings.wallet.guide.automationTab")}>
                <View className="bg-accent h-8 w-8 items-center justify-center rounded-full">
                    <HugeiconsIcon color={colors.accentForeground} icon={PlusSignIcon} size={16} strokeWidth={2.4} />
                </View>
            </RowShell>
            <RowShell icon="Wallet01" title={t("settings.wallet.guide.wallet")}>
                <HugeiconsIcon color={colors.subtle} icon={ArrowRight01Icon} size={16} strokeWidth={2.2} />
            </RowShell>
        </SettingsCard>
    );
}
