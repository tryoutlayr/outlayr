import { Image } from "expo-image";
import type { ReactNode } from "react";
import { Platform, Pressable, ScrollView, View } from "react-native";
import Animated, { FadeIn, LayoutAnimationConfig, ReduceMotion } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import oriWave from "@/assets/images/ori/wave.webp";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useNow } from "@/data/use-now";
import { newYearPaywall } from "@/domain/new-year-promo";
import type { LimitOffer } from "@/domain/paywall-limit";
import type { PaywallTrigger } from "@/domain/paywall-trigger";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLongWait } from "@/hooks/use-long-wait";
import { useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import { openWebLink } from "@/lib/web-link";
import { useScreenSize, useWideScreen } from "@/navigation/screen-frame";

import { BandChrome } from "./band-chrome";
import { CancelAsk } from "./cancel-ask";
import { FeatureRow, KeepRow } from "./feature-rows";
import { LegalRow } from "./legal-row";
import { LimitBlock, limitHeadingKey, limitLineKey } from "./limit-block";
import { PaywallCta } from "./paywall-cta";
import { BoltMark, StickerCard } from "./paywall-icons";
import { PAYWALL } from "./paywall-palette";
import type { BandCopy, PaywallPersonal } from "./paywall-parts";
import {
    BandGlow,
    ctaLabelOf,
    Cta,
    Dock,
    fromPrice,
    KeepLine,
    rowsOf,
    TierTile,
    trialHighlight,
    TILE_HEIGHT,
    TrialTerms,
} from "./paywall-parts";
import { PaywallWide } from "./paywall-wide";
import { PlanChoices } from "./plan-choices";
import { PlanComparison, TrialTimeline } from "./plan-comparison";
import { ProStatusBody, proActionOf, proSubline } from "./pro-status";
import { PurchaseFailure, NoCloudNotice } from "./sale-notices";
import { StoreTerms } from "./store-terms";
import { usePaywallFlow } from "./use-paywall-flow";
import type { LeaveOutcome, PaywallFlow } from "./use-paywall-flow";

const BAND_HEIGHT = 272;
const TILE_OVERLAP = 48;
const TILE_TOP = BAND_HEIGHT - TILE_OVERLAP;
const HERO_HEIGHT = TILE_TOP + TILE_HEIGHT;
const ORI_SIZE = 230;
const ORI_TOP = 18;
const ORI_RIGHT = -6;
const COPY_WIDTH = 210;
const COPY_END = 20 + COPY_WIDTH + 2;
// The mascot's arm starts this far into its transparent frame.
const ORI_ARM = 0.183;

/** Long copy runs down beside the mascot, so on a narrow phone it shrinks until its arm clears the text. */
const oriSizeBeside = (width: number) => Math.min(ORI_SIZE, (width - ORI_RIGHT - COPY_END) / (1 - ORI_ARM));
const MODE_ENTERING = FadeIn.duration(220).reduceMotion(ReduceMotion.System);

function Band({
    content,
    copy,
    height,
    longHeading,
    minHeight,
    paddingBottom,
    sticker,
}: {
    content?: ReactNode;
    copy: BandCopy;
    height?: number;
    longHeading: boolean;
    minHeight?: number;
    paddingBottom: number;
    sticker: "card" | null;
}) {
    const insets = useSafeAreaInsets();
    const { width } = useScreenSize();
    const oriSize = longHeading ? oriSizeBeside(width) : ORI_SIZE;
    const padding = {
        paddingBottom,
        paddingLeft: 20,
        paddingRight: 20,
        // Android draws an opaque header above the band, which already clears the status bar.
        paddingTop: (Platform.OS === "ios" ? insets.top : 0) + 8,
    };
    return (
        <View style={{ backgroundColor: PAYWALL.orange, height, minHeight, overflow: "hidden" }}>
            <BandGlow />
            {content === undefined ? (
                <>
                    <View style={padding}>
                        <View style={{ alignItems: "center", flexDirection: "row", gap: 9 }}>
                            <BoltMark size={26} />
                            <Text
                                className="font-mono text-[10.5px] tracking-[1.3px] uppercase"
                                style={{ color: PAYWALL.ink }}
                            >
                                {copy.eyebrow}
                            </Text>
                        </View>
                        <Text
                            accessibilityRole="header"
                            className={cn(
                                "font-sans-bold",
                                longHeading ? "text-[32px] leading-[34px]" : "text-[40px] leading-[40px]"
                            )}
                            style={{ color: PAYWALL.ink, letterSpacing: -1.6, marginTop: 18, width: COPY_WIDTH }}
                        >
                            {copy.heading}
                        </Text>
                        <Text
                            className="font-sans-bold text-[14px] leading-[18px]"
                            style={{ color: PAYWALL.ink, marginTop: 4, width: COPY_WIDTH }}
                        >
                            {copy.sub}
                        </Text>
                    </View>
                    <Image
                        contentFit="contain"
                        source={oriWave}
                        style={{
                            height: oriSize,
                            position: "absolute",
                            right: ORI_RIGHT,
                            top: ORI_TOP + ORI_SIZE - oriSize,
                            width: oriSize,
                        }}
                    />
                    {sticker === "card" ? (
                        <View style={{ position: "absolute", right: 0, top: 160 }}>
                            <StickerCard />
                        </View>
                    ) : null}
                </>
            ) : (
                <View style={padding}>{content}</View>
            )}
        </View>
    );
}

/** The status screen's one action: confirm a purchase the server missed, or open the store's own sheet. */
function ProStatusActions({ flow, wide }: { flow: PaywallFlow; wide: boolean }) {
    const t = useTranslation();
    const action = proActionOf(flow);
    const checking = useLongWait(flow.busy === "confirm");
    return (
        <>
            {action === null ? null : (
                <Cta
                    busy={action.kind === "confirm" && checking}
                    busyLabel={t("pro.checking")}
                    disabled={flow.busy !== null || (action.kind === "confirm" && checking)}
                    label={t(action.label, action.params)}
                    onPress={action.kind === "confirm" ? flow.confirm : () => openWebLink(action.url)}
                    testID={action.kind === "confirm" ? "paywall-confirm" : "paywall-manage"}
                />
            )}
            {flow.failure === null ? null : <PurchaseFailure message={t(flow.failure)} />}
            {flow.ownsLeave ? (
                <View style={{ paddingTop: 8 }}>
                    <PaywallCta
                        busy={false}
                        busyLabel=""
                        disabled={false}
                        label={t("common.continue")}
                        onPress={() => flow.leave("pro")}
                        testID="paywall-continue"
                    />
                </View>
            ) : null}
            <LegalRow
                disabled={flow.busy !== null}
                noCloud={flow.noCloud}
                onRestore={flow.restore}
                restoring={flow.busy === "restore"}
                wrap={wide}
            />
        </>
    );
}

// "fixed" lays the tiles over a band of set height, "grown" over the edge of one that grew to fit its copy.
type Overlap = "fixed" | "grown" | null;

interface BandLayout {
    height?: number;
    minHeight?: number;
    overlap: Overlap;
    paddingBottom: number;
}

function bandLayoutOf({
    buys,
    largeText,
    newYear,
    personal,
    tiled,
}: {
    buys: boolean;
    largeText: boolean;
    newYear: boolean;
    personal: boolean;
    tiled: boolean;
}): BandLayout {
    // Large text grows the band to its copy and stacks the tiles below it.
    if (!buys || largeText) {
        return { overlap: null, paddingBottom: 28 };
    }
    if (newYear) {
        return tiled
            ? { minHeight: BAND_HEIGHT, overlap: "grown", paddingBottom: TILE_OVERLAP + 16 }
            : { minHeight: BAND_HEIGHT, overlap: null, paddingBottom: 28 };
    }
    // Personal copy runs longer in some languages, so its band grows to fit and the tiles stack below it.
    // Short personal copy still clears Ori and the sticker, which sit at fixed offsets.
    if (personal) {
        return { minHeight: TILE_TOP, overlap: null, paddingBottom: 28 };
    }
    return { height: BAND_HEIGHT, overlap: tiled ? "fixed" : null, paddingBottom: 0 };
}

function Hero({ band, overlap, tiles }: { band: ReactNode; overlap: Overlap; tiles: readonly ReactNode[] }) {
    if (tiles.length === 0) {
        return band;
    }
    if (overlap === "grown") {
        return (
            <>
                {band}
                <View style={{ flexDirection: "row", gap: 12, marginTop: -TILE_OVERLAP, paddingHorizontal: 20 }}>
                    {tiles}
                </View>
            </>
        );
    }
    if (overlap === "fixed") {
        return (
            <View style={{ height: HERO_HEIGHT }}>
                {band}
                <View
                    style={{ flexDirection: "row", gap: 12, left: 20, position: "absolute", right: 20, top: TILE_TOP }}
                >
                    {tiles}
                </View>
            </View>
        );
    }
    return (
        <>
            {band}
            <View style={{ gap: 12, paddingHorizontal: 20, paddingTop: 16 }}>{tiles}</View>
        </>
    );
}

export function Paywall({
    band,
    limit,
    onLeave,
    personal,
    trigger,
    waiting,
}: {
    band?: ReactNode;
    limit?: LimitOffer | null;
    onLeave?: (outcome: LeaveOutcome) => void;
    personal?: PaywallPersonal;
    trigger?: typeof PaywallTrigger.Type;
    waiting?: number;
}) {
    const flow = usePaywallFlow({ onLeave, trigger, waiting });
    return <PaywallView band={band} flow={flow} limit={limit} personal={personal} />;
}

function newYearCopyOf(flow: PaywallFlow, banking: boolean, t: TranslateFn): BandCopy {
    const percent = flow.choices.find((plan) => plan.period === "annual")?.savingsPercent ?? null;
    // Until the store's prices load there is no saving to quote, so the everyday line holds the place.
    const everyday = t(banking ? "pro.v2.banking.sub" : "pro.v2.sub");
    return {
        eyebrow: t("pro.newYear.badge"),
        heading: t("pro.newYear.title"),
        sub: percent === null ? everyday : t(banking ? "pro.newYear.banking.sub" : "pro.newYear.sub", { percent }),
    };
}

function bandCopyOf(flow: PaywallFlow, offer: PaywallPersonal | undefined, newYear: boolean, t: TranslateFn): BandCopy {
    if (flow.mode === "pro") {
        return { eyebrow: t("pro.v2.eyebrow"), heading: t("pro.v2.pro.title"), sub: proSubline(flow, t) };
    }
    const banking = flow.tier === "pro_banking";
    if (newYear) {
        return newYearCopyOf(flow, banking, t);
    }
    return {
        eyebrow: t(banking ? "pro.v2.banking.eyebrow" : "pro.v2.eyebrow"),
        heading: offer?.heading ?? t("pro.v2.title"),
        sub: offer?.sub ?? t(banking ? "pro.v2.banking.sub" : "pro.v2.sub"),
    };
}

function OfferHeader({ copy, flow }: { copy: BandCopy; flow: PaywallFlow }) {
    const t = useTranslation();
    const { top } = useSafeAreaInsets();
    return (
        <>
            <View
                className="flex-row items-center gap-2 px-5 pb-3"
                style={{ backgroundColor: PAYWALL.orange, paddingTop: Platform.OS === "ios" ? top + 12 : 12 }}
            >
                <View className="flex-1 gap-1">
                    <Text className="font-sans-bold text-subtitle" style={{ color: PAYWALL.ink }}>
                        {copy.eyebrow}
                    </Text>
                    <Text
                        accessibilityRole="header"
                        className="font-sans-bold text-[28px] leading-8 tracking-tight"
                        style={{ color: PAYWALL.ink }}
                    >
                        {copy.heading}
                    </Text>
                </View>
                <Image contentFit="contain" source={oriWave} style={{ width: 94, height: 94 }} />
            </View>
            {flow.tiers.length > 0 ? (
                <View
                    accessibilityRole="radiogroup"
                    className="mx-5 mt-3 flex-row rounded-xl p-1"
                    style={{ backgroundColor: PAYWALL.line }}
                >
                    {flow.tiers.map((tier) => {
                        const current = flow.mode === "upgrade" && tier === "pro";
                        const selected = flow.tier === tier;
                        return (
                            <Pressable
                                key={tier}
                                accessibilityRole="radio"
                                accessibilityState={{ checked: selected, disabled: current }}
                                disabled={current}
                                onPress={() => flow.selectTier(tier)}
                                testID={`paywall-tile-${tier}`}
                                className="min-h-11 flex-1 items-center justify-center rounded-lg p-1"
                                style={{ backgroundColor: selected ? PAYWALL.cream : undefined }}
                            >
                                <Text
                                    className="text-subtitle font-sans-bold text-center"
                                    style={{ color: selected ? PAYWALL.ink : PAYWALL.muted }}
                                >
                                    {t(tier === "pro" ? "pro.v2.tile.pro" : "pro.v2.tile.proBanking")}
                                </Text>
                                {current ? (
                                    <Text className="text-caption" style={{ color: PAYWALL.muted }}>
                                        {t("pro.v2.tile.current")}
                                    </Text>
                                ) : null}
                            </Pressable>
                        );
                    })}
                </View>
            ) : null}
        </>
    );
}

function OfferBody({
    flow,
    keep,
    limitBlock,
    original,
}: {
    flow: PaywallFlow;
    keep: PaywallPersonal["keep"];
    limitBlock: ReactNode;
    original: boolean;
}) {
    const rows = rowsOf(flow.tier).filter((row) => row.title !== "pro.v2.row.accounts" || keep === undefined);
    const { plan } = flow;
    return flow.mode === "pro" ? (
        <ProStatusBody flow={flow} />
    ) : (
        <View style={{ gap: 14 }}>
            {limitBlock}
            {keep === undefined ? null : <KeepRow detail={keep.detail} domains={keep.domains} title={keep.title} />}
            {flow.mode === "buy" && plan?.period === "annual" && plan.trial !== null && !original ? (
                <TrialTimeline days={plan.trial.days} price={plan.priceString} />
            ) : null}
            {original || flow.mode === "upgrade" || keep !== undefined ? (
                rows.map((row) => <FeatureRow detail={row.detail} icon={row.icon} key={row.title} title={row.title} />)
            ) : (
                <PlanComparison tier={flow.tier} />
            )}
        </View>
    );
}

function limitOf(flow: PaywallFlow, limit: LimitOffer | null, wide: boolean, t: TranslateFn) {
    if (limit === null || flow.mode !== "buy") {
        return { block: null };
    }
    const line = t(limitLineKey(limit));
    return {
        // The wide band already carries the line about Pro under its heading.
        block: <LimitBlock lead={wide ? null : line} limit={limit} trigger={flow.trigger} />,
        copy: { heading: t(limitHeadingKey(limit)), sub: line },
    };
}

export function PaywallView({
    band: bandOverride,
    flow,
    limit = null,
    personal,
}: {
    band?: ReactNode;
    flow: PaywallFlow;
    limit?: LimitOffer | null;
    personal?: PaywallPersonal;
}) {
    const t = useTranslation();
    const largeText = useAccessibilityTextSize();
    const wideScreen = useWideScreen();
    // Android keeps the stacked phone layout; the two-panel offer is drawn for the Duo.
    const wide = Platform.OS === "ios" && wideScreen && !largeText;
    const buys = flow.mode === "buy" || flow.mode === "upgrade";
    // The status page keeps its own copy: a saved purchase is not an offer.
    const offer = flow.mode === "pro" ? undefined : personal;
    const atLimit = limitOf(flow, limit, wide, t);
    const pitch = atLimit.copy ?? offer;

    // An upgrade switches a paid plan, so only a first purchase gets the seasonal offer.
    const seasonal = newYearPaywall(flow.trigger, useNow()) && flow.mode === "buy";
    const newYear = seasonal && pitch === undefined;
    const copy = bandCopyOf(flow, pitch, newYear, t);

    const sticker = flow.tier === "pro_banking" ? "card" : null;
    const tiers = buys ? flow.tiers : [];
    const { overlap, ...bandSize } = bandLayoutOf({
        buys,
        largeText,
        newYear,
        personal: pitch !== undefined,
        tiled: tiers.length > 0,
    });
    const band = (
        <Band
            content={bandOverride}
            copy={copy}
            longHeading={newYear}
            sticker={largeText ? null : sticker}
            {...bandSize}
        />
    );
    const tiles = tiers.map((tier) => (
        <TierTile
            current={flow.mode === "upgrade" && tier === "pro"}
            grow={wide}
            key={tier}
            onPress={() => flow.selectTier(tier)}
            price={fromPrice(flow.plans, tier)}
            selected={tier === flow.tier}
            stacked={!wide && overlap === null}
            tier={tier}
            // An upgrade never carries a trial, and monthly plans have none.
            trialDays={trialHighlight(
                flow.plans,
                tier,
                flow.bankRegion && flow.mode === "buy" && flow.period === "annual"
            )}
        />
    ));
    const original = flow.trigger === "onboarding" || bandOverride !== undefined;
    // Another pitch, like auto-log's held entries, keeps the tall band.
    const compact = buys && !original && !wide && !newYear && pitch === atLimit.copy;
    const hero = compact ? (
        <OfferHeader copy={copy} flow={flow} />
    ) : (
        <Hero band={band} overlap={overlap} tiles={tiles} />
    );

    const body = <OfferBody flow={flow} keep={offer?.keep} limitBlock={atLimit.block} original={original} />;

    const dock =
        flow.mode === "pro" ? (
            <ProStatusActions flow={flow} wide={wide} />
        ) : (
            <>
                {flow.noCloud ? <NoCloudNotice /> : null}
                {flow.canBuy ? (
                    <>
                        <PlanChoices
                            compact={compact && !largeText}
                            disabled={flow.busy !== null}
                            empty={flow.empty}
                            onRetry={flow.retry}
                            onSelect={flow.select}
                            plans={flow.plans === null ? null : flow.choices}
                            selected={flow.period}
                            trialKeepsSaving={seasonal}
                            trialPerMonth={flow.trigger !== "onboarding"}
                        />
                        <StoreTerms plan={flow.plan} />
                        {flow.plan?.trial == null ? <KeepLine /> : null}
                        {flow.failure === null ? null : <PurchaseFailure message={t(flow.failure)} />}
                        <Cta
                            busy={flow.busy === "buy"}
                            busyLabel={t("pro.cta.unlocking")}
                            disabled={flow.plan === null || flow.busy !== null}
                            label={ctaLabelOf(flow.plan, flow.mode, newYear, t)}
                            onPress={flow.buy}
                            testID="paywall-cta"
                        />
                        {flow.cancelAsk === null ? null : (
                            <CancelAsk
                                disabled={flow.busy !== null}
                                onAnswer={flow.answerCancel}
                                onSkip={flow.skipCancel}
                                state={flow.cancelAsk}
                            />
                        )}
                        <TrialTerms plan={flow.plan} />
                    </>
                ) : null}
                {/* Onboarding locks Back, so without this a free user has no way past the offer. */}
                {flow.ownsLeave ? (
                    <Pressable
                        accessibilityRole="button"
                        disabled={flow.busy !== null}
                        onPress={() => flow.leave("dismissed")}
                        testID="paywall-not-now"
                    >
                        <Text
                            className="font-sans-medium text-subtitle pt-3 text-center"
                            style={{ color: PAYWALL.muted }}
                        >
                            {t("auth.signIn.notNow")}
                        </Text>
                    </Pressable>
                ) : null}
                <LegalRow
                    disabled={flow.busy !== null}
                    noCloud={flow.noCloud}
                    onRestore={flow.restore}
                    restoring={flow.busy === "restore"}
                    wrap={wide}
                />
            </>
        );

    // Keyed by mode so the sale a status page opens fades in at its headline, not the status scroll offset.
    let content: ReactNode;
    if (wide) {
        content = (
            <PaywallWide
                band={bandOverride}
                body={body}
                copy={copy}
                dock={dock}
                // A limit's rows push the plans below the fold on a landscape iPad.
                pinDock={flow.mode === "pro" || atLimit.block !== null}
                sticker={sticker}
                tiles={tiles}
            />
        );
    } else if (largeText) {
        content = (
            <ScrollView contentContainerStyle={{ flexGrow: 1 }}>
                {hero}
                <View style={{ flexGrow: 1, paddingHorizontal: 20, paddingTop: compact ? 12 : 26 }}>{body}</View>
                <Dock>{dock}</Dock>
            </ScrollView>
        );
    } else {
        content = (
            <>
                {/* A pinned hero plus the dock outgrow short Android screens,
                    which pushed the dock under the nav bar. */}
                <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 16 }}>
                    {hero}
                    <View style={{ paddingHorizontal: 20, paddingTop: compact ? 12 : 26 }}>{body}</View>
                </ScrollView>
                <Dock>{dock}</Dock>
            </>
        );
    }

    return (
        <LayoutAnimationConfig skipEntering>
            <View className="flex-1" style={{ backgroundColor: PAYWALL.ground }}>
                <BandChrome />
                <Animated.View className="flex-1" entering={MODE_ENTERING} key={flow.mode}>
                    {content}
                </Animated.View>
            </View>
        </LayoutAnimationConfig>
    );
}
