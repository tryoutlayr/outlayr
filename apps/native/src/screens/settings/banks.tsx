import MoreHorizontalIcon from "@hugeicons-pro/core-stroke-rounded/MoreHorizontalIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { api } from "@outlayr/backend/convex/_generated/api";
import { resolveInstitutionDomain } from "@outlayr/money/institution-map";
import { merchantKey } from "@outlayr/money/merchant-key";
import type { InstitutionGroup } from "@outlayr/shared/linked-banks";
import { useQueries } from "convex/react";
import { Image } from "expo-image";
import { Stack, useLocalSearchParams } from "expo-router";
import { Fragment, useContext, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Keyboard, Platform, View } from "react-native";
import type { SearchBarCommands } from "react-native-screens";

import { AmountsHiddenContext } from "@/components/amount-text";
import { CloseToolbar } from "@/components/close-toolbar";
import { InlineFailure } from "@/components/form/inline-failure";
import { LinkRow } from "@/components/list/list-row";
import { useArea } from "@/components/settings/area-context";
import { AreaAmount, AreaPicture } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { BankLogo, ConnectionLogo } from "@/components/settings/connection-logo";
import { CONNECTION_ROW_LOGO } from "@/components/settings/connection-row";
import { KeyboardRoom } from "@/components/settings/keyboard-room";
import { LogoGrid } from "@/components/settings/logo-grid";
import { LogoStack, LogoTile } from "@/components/settings/logo-tile";
import { SettingsCard } from "@/components/settings/settings-card";
import { SettingsScreen } from "@/components/settings/settings-screen";
import { SettingsSearchBar } from "@/components/settings/settings-search-bar";
import { SheetSearchBar } from "@/components/settings/sheet-search-bar";
import { SheetHeader } from "@/components/sheet-header";
import { Text } from "@/components/text";
import { useDisplaySettings, useSetting } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useNow } from "@/data/use-now";
import { useSyncStatus } from "@/data/use-sync-status";
import { formatSignedAmount } from "@/domain/account-display";
import { formatSentenceDate } from "@/domain/dates";
import {
    accountTitle,
    bankAmount,
    BANK_LINK_ROUTE,
    banksScreen,
    bankTotal,
    byInstitution,
    repairTarget,
} from "@/domain/linked-banks";
import type { BankGate, BankInstitution, KeptBankAccount, LinkedBankAccount } from "@/domain/linked-banks";
import { maskedAmount } from "@/domain/money";
import { useBankConnectEntry } from "@/hooks/use-bank-connect-entry";
import { useBankOverview } from "@/hooks/use-bank-overview";
import { useLongWait } from "@/hooks/use-long-wait";
import { useOpenPersonal } from "@/hooks/use-open-personal";
import { useCreateAccount, useOpenPaywall } from "@/hooks/use-pro-gate";
import { useRegionCode } from "@/hooks/use-region-code";
import { useSheetSurface } from "@/hooks/use-sheet-surface";
import type { TranslationKey } from "@/i18n/catalog";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import type { Language } from "@/i18n/languages";
import { activeProfileId } from "@/lib/active-profile";
import { openInAppBrowser } from "@/lib/app-handoff";
import { useAuthSession } from "@/lib/auth-session";
import { BANKING_READY, institutionSearchArgs, repairProviders } from "@/lib/banking-providers";
import { legalUrl } from "@/lib/legal-url";
import { ScreenChrome } from "@/navigation/list-detail";
import { PageRedirect, usePageRouter } from "@/navigation/page-router";
import { useWaitedOffline } from "@/screens/transaction/use-ori-thread";
import { useColors } from "@/theme/use-colors";

import { BankButton, BankGlyph, bankStatusLine, CardAction, kindLabel, useBankLink } from "./bank-parts";
import { dayInWords } from "./connections";
import { KeptBanks, useKeptDeletion } from "./kept-banks";

const NO_ACCOUNTS: readonly LinkedBankAccount[] = [];
const NO_KEPT: readonly KeptBankAccount[] = [];
const NO_REQUEST = {};
const ENTRY_LOGO = 36;
const PICTURE = 40;
const BESIDE_AMOUNT = 56;

type BankLink = ReturnType<typeof useBankLink>;

/** Where a bank screen sits: its own page, the link sheet, or a step of onboarding. */
type BankPlace = "onboarding" | "page" | "sheet";

const GATE_COPY: Record<
    BankGate,
    { action: TranslationKey; body: TranslationKey; eyebrow?: TranslationKey; title: TranslationKey }
> = {
    free: {
        action: "settings.banks.gate.free.action",
        body: "settings.banks.gate.free.body",
        eyebrow: "settings.banks.gate.free.eyebrow",
        title: "nav.settings.banks",
    },
    lapsed: {
        action: "settings.banks.gate.lapsed.action",
        body: "settings.banks.gate.lapsed.body",
        title: "settings.banks.gate.lapsed.title",
    },
    personal: {
        action: "settings.banks.gate.personal.action",
        body: "settings.banks.gate.personal.body",
        title: "settings.banks.gate.personal.title",
    },
    sync: {
        action: "settings.banks.gate.sync.action",
        body: "settings.banks.gate.sync.body",
        title: "settings.banks.gate.sync.title",
    },
};

export function LinkedBanks() {
    return <BanksRoute mode="list" />;
}

export function LinkBank() {
    const params = useLocalSearchParams<{ q?: string | string[]; repair?: string | string[] }>();
    const query = Array.isArray(params.q) ? undefined : params.q;
    const repair = Array.isArray(params.repair) ? undefined : params.repair;
    return <BanksRoute mode="link" query={query} repair={repair} />;
}

function BankFrame({
    children,
    header,
    place = "page",
    title,
}: {
    children: ReactNode;
    header?: ReactNode;
    place?: BankPlace;
    title: string;
}) {
    if (place === "page") {
        return (
            <>
                <ScreenChrome>
                    <Stack.Screen options={{ title }} />
                </ScreenChrome>
                <AreaPage area="automation" header={header} keyboardShouldPersistTaps="handled" title={title}>
                    {children}
                </AreaPage>
            </>
        );
    }
    const content = (
        <SettingsScreen gutter={16} keyboardShouldPersistTaps="handled">
            <View className="pt-3">{children}</View>
        </SettingsScreen>
    );
    if (place === "onboarding") {
        return content;
    }
    return (
        <View className="flex-1">
            <SheetHeader title={title} />
            <CloseToolbar placement="right" />
            {content}
        </View>
    );
}

function BanksRoute({ mode, query, repair }: { mode: "link" | "list"; query?: string; repair?: string }) {
    const db = useDatabase();
    const router = usePageRouter();
    const t = useTranslation();
    const { accountId } = useAuthSession();
    const syncOn = useSyncStatus(db).enabled;
    const overview = useBankOverview();
    const ready = overview.kind === "ready" ? overview.overview : null;
    const keptAccounts = ready?.lapsed ?? NO_KEPT;
    const deletion = useKeptDeletion(keptAccounts);
    // Offline, Convex keeps a query waiting with no error.
    const offline = useWaitedOffline(overview.kind === "loading");
    const linking = mode === "link";
    const place = linking ? "sheet" : "page";
    const bankLink = useBankLink({
        accounts: ready?.accounts ?? NO_ACCOUNTS,
        failedRoute: "/settings/integrations/banks/failed",
        onFinished: linking ? () => router.back() : undefined,
        replaces: linking,
    });
    const repairing = repairTarget(ready?.accounts ?? NO_ACCOUNTS, repair);
    const screen = banksScreen({
        mode,
        overview,
        personal: activeProfileId() === undefined,
        bankingReady: BANKING_READY,
        signedIn: accountId !== null,
        syncOn,
    });

    const lapsed = screen.kind === "gate" && screen.gate === "lapsed";
    const kept = linking ? null : (
        <KeptBanks
            accounts={keptAccounts}
            deletion={deletion}
            planBack={ready?.access === "allowed"}
            title={lapsed ? undefined : t("settings.banks.kept.title")}
        />
    );

    if (screen.kind === "hidden") {
        return <PageRedirect href="/settings/integrations" />;
    }
    if (linking && ready !== null && repairing.kind === "missing") {
        return (
            <BankFrame place={place} title={t("settings.banks.linkTitle")}>
                <InlineFailure message={t("settings.banks.repairMissing")} />
            </BankFrame>
        );
    }

    switch (screen.kind) {
        case "failed":
        case "loading": {
            const failed = offline || screen.kind === "failed";
            return (
                <BankFrame place={place} title={t(linking ? "settings.banks.linkTitle" : "settings.banks.title")}>
                    <InlineFailure message={failed ? t("settings.banks.failed") : null} />
                </BankFrame>
            );
        }
        case "gate": {
            return <BankGateView gate={screen.gate} kept={kept} place={place} />;
        }
        case "entry": {
            return (
                <BankEntry
                    bankLink={bankLink}
                    initialQuery={query}
                    kept={kept}
                    onLeave={
                        linking
                            ? () => {
                                  router.back();
                              }
                            : undefined
                    }
                    place={place}
                    repair={repairing.kind === "found" ? repairing.account.id : null}
                    repairProvider={repairing.kind === "found" ? repairing.account.provider : null}
                />
            );
        }
        default: {
            return <BanksList accounts={screen.accounts} kept={kept} />;
        }
    }
}

/** The link step a new Pro reaches from onboarding; a finished link moves on to watch the first charges land. */
export function OnboardingLinkBank() {
    const router = usePageRouter();
    const overview = useBankOverview();
    const ready = overview.kind === "ready" ? overview.overview : null;
    const bankLink = useBankLink({
        accounts: ready?.accounts ?? NO_ACCOUNTS,
        failedRoute: "/onboarding/bank-link-failed",
        onAdded: (added, institution) => {
            router.replace({
                params: { bank: institution.name, ids: added.join(",") },
                pathname: "/onboarding/bank-linked",
            });
        },
        onFinished: () => router.back(),
    });

    return <BankEntry bankLink={bankLink} manual={false} place="onboarding" repair={null} repairProvider={null} />;
}

const SHOWN_BANKS = (["Chase", "bofa", "wells"] as const).map((id) => ({
    id,
    logo: id === "Chase" ? <BankLogo institution={id} size={PICTURE} /> : <ConnectionLogo id={id} size={PICTURE} />,
}));

/** The area's words over a statement, for a gate that needs a plan. */
function Eyebrow({ children }: { children: string }) {
    const { ink } = useArea();
    return (
        <Text className="text-caption font-sans-semibold pb-0.5" maxFontSizeMultiplier={2} style={{ color: ink }}>
            {children}
        </Text>
    );
}

export function BankGateView({ gate, kept, place = "page" }: { gate: BankGate; kept?: ReactNode; place?: BankPlace }) {
    const t = useTranslation();
    const router = usePageRouter();
    const openPaywall = useOpenPaywall();
    const { openPersonal, switching } = useOpenPersonal();
    const copy = GATE_COPY[gate];
    const lapsed = gate === "lapsed";
    // The other gates ask for sync or the Personal profile, not for a bank.
    const trackBankClick = useBankConnectEntry("settings_banks", gate === "free" || lapsed);

    const act = () => {
        switch (gate) {
            case "sync": {
                router.push("/settings/sync");
                return;
            }
            case "personal": {
                openPersonal();
                return;
            }
            case "free":
            case "lapsed": {
                trackBankClick(true);
                openPaywall("banks");
                return;
            }
            default: {
                const unhandled: never = gate;
                return unhandled;
            }
        }
    };

    const eyebrow = copy.eyebrow && t(copy.eyebrow);
    const button = <BankButton disabled={switching} label={t(copy.action)} onPress={act} />;
    if (place === "page") {
        return (
            <BankFrame
                header={
                    <>
                        {eyebrow ? <Eyebrow>{eyebrow}</Eyebrow> : null}
                        <AreaPicture
                            art={lapsed ? undefined : <LogoStack logos={SHOWN_BANKS} size={PICTURE} />}
                            caption={t(copy.body)}
                            title={t(copy.title)}
                        />
                    </>
                }
                title={t("settings.banks.title")}
            >
                {button}
                {kept}
            </BankFrame>
        );
    }
    return (
        <BankFrame place={place} title={t("settings.banks.linkTitle")}>
            <View className="gap-1 px-1 pb-5">
                {eyebrow ? <Text className="text-muted text-caption font-sans-semibold">{eyebrow}</Text> : null}
                <Text accessibilityRole="header" className="text-foreground font-sans-bold text-title">
                    {t(copy.title)}
                </Text>
                <Text className="text-muted text-subtitle">{t(copy.body)}</Text>
            </View>
            {button}
        </BankFrame>
    );
}

const CATCH_ALL_COPY = {
    CA: { detail: "settings.banks.search.other.CA.detail", title: "settings.banks.search.other.CA" },
    US: { detail: "settings.banks.search.other.US.detail", title: "settings.banks.search.other.US" },
} as const satisfies Record<string, { detail: TranslationKey; title: TranslationKey }>;

const REGION_NAMES = new Map<Language, Intl.DisplayNames | null>();

// Hermes may ship without DisplayNames, so the code itself remains the fallback.
function regionName(language: Language, country: string): string {
    let names = REGION_NAMES.get(language);
    if (names === undefined) {
        try {
            names = new Intl.DisplayNames([language], { type: "region" });
        } catch {
            names = null;
        }
        REGION_NAMES.set(language, names);
    }
    return names?.of(country) ?? country;
}

function institutionCopy(t: TranslateFn, language: Language, institution: BankInstitution) {
    if (institution.catchAll && (institution.country === "CA" || institution.country === "US")) {
        const copy = CATCH_ALL_COPY[institution.country];
        return { detail: t(copy.detail), title: t(copy.title) };
    }
    return { detail: regionName(language, institution.country), title: institution.name };
}

function InstitutionLogo({ logo }: { logo: string | null }) {
    const colors = useColors();
    return logo === null ? (
        <LogoTile background={colors.border} size={ENTRY_LOGO}>
            <BankGlyph size={ENTRY_LOGO} />
        </LogoTile>
    ) : (
        <LogoTile size={ENTRY_LOGO}>
            <Image
                accessible={false}
                contentFit="cover"
                source={logo}
                style={{ height: ENTRY_LOGO, width: ENTRY_LOGO }}
            />
        </LogoTile>
    );
}

function useBankConsent() {
    const t = useTranslation();
    const { language } = useLanguage();
    return {
        footer: t("settings.banks.consent"),
        footerLink: {
            label: t("settings.banks.consent.privacy"),
            onPress: () => {
                openInAppBrowser(legalUrl("privacy", language)).catch(() => undefined);
            },
        },
    };
}

function BankSearch({
    onChangeText,
    place,
    value,
}: {
    onChangeText: (text: string) => void;
    place: BankPlace;
    value: string;
}) {
    const t = useTranslation();
    const surface = useSheetSurface();
    const ref = useRef<SearchBarCommands>(null);
    const placeholder = t("settings.banks.search.placeholder");
    // A sheet has no app bar on Android, so its search sits in the content there.
    if (place === "sheet") {
        return (
            <View className={Platform.OS === "android" ? "pt-4" : undefined}>
                <KeyboardRoom surface={surface} />
                <SheetSearchBar
                    autoCapitalize="none"
                    onChangeText={onChangeText}
                    placeholder={placeholder}
                    value={value}
                />
            </View>
        );
    }
    return (
        <SettingsSearchBar
            autoCapitalize="none"
            onChangeText={onChangeText}
            onClear={() => onChangeText("")}
            placeholder={placeholder}
            ref={ref}
        />
    );
}

export function BankEntry({
    bankLink,
    initialQuery,
    kept,
    manual = true,
    onLeave,
    place = "page",
    repair,
    repairProvider,
}: {
    bankLink: BankLink;
    initialQuery?: string;
    kept?: ReactNode;
    /** Onboarding has no account form to fall back to: its stack ends before the ledger's. */
    manual?: boolean;
    onLeave?: () => void;
    place?: BankPlace;
    repair: LinkedBankAccount["id"] | null;
    repairProvider: BankInstitution["provider"] | null;
}) {
    const t = useTranslation();
    const { language } = useLanguage();
    const createAccount = useCreateAccount();
    const region = useRegionCode();
    const [query, setQuery] = useState(initialQuery ?? "");
    const [previous, setPrevious] = useState<readonly BankInstitution[]>([]);
    const [tapped, setTapped] = useState<BankInstitution["id"] | null>(null);
    const providers = repairProviders(repairProvider);
    const unavailable = providers.length === 0;
    const found: readonly BankInstitution[] | Error | undefined = useQueries(
        unavailable
            ? NO_REQUEST
            : {
                  institutions: {
                      args: institutionSearchArgs(query, region?.toUpperCase() ?? null, providers),
                      query: api.banking.searchInstitutions,
                  },
              }
    ).institutions;
    const failed = found instanceof Error;
    const loaded = failed ? null : found;
    const rows = loaded ?? previous;
    const settled = loaded !== undefined && loaded !== null;
    const noMatch = settled && query.trim() !== "" && !rows.some((row) => !row.catchAll);
    const offline = useWaitedOffline(loaded === undefined && !unavailable);
    const stuck = (failed || offline) && rows.length === 0 && !unavailable;
    const offerManual = manual && (noMatch || stuck);
    const slow = useLongWait(bankLink.busy);
    const busyId = slow ? tapped : null;
    const consent = useBankConsent();
    const linking = rows.find((row) => row.id === busyId);

    const changeQuery = (next: string) => {
        setPrevious(rows);
        setQuery(next);
    };

    return (
        <BankFrame
            header={
                <AreaPicture
                    art={
                        linking ? (
                            <InstitutionLogo logo={linking.logo} />
                        ) : (
                            <LogoStack logos={SHOWN_BANKS} size={PICTURE} />
                        )
                    }
                    title={t(linking ? "settings.banks.entry.busy" : "settings.banks.region")}
                />
            }
            place={place}
            title={t("settings.banks.linkTitle")}
        >
            {unavailable ? null : <BankSearch onChangeText={changeQuery} place={place} value={query} />}
            <InlineFailure message={bankLink.failed ? t("settings.banks.linkFailed") : null} />
            <SettingsCard {...consent}>
                {unavailable ? <CardNote>{t("settings.banks.repair.unavailable")}</CardNote> : null}
                {stuck ? (
                    <View className="py-3">
                        <InlineFailure message={t("settings.banks.search.failed")} />
                    </View>
                ) : null}
                {noMatch ? <CardNote>{t("settings.banks.search.noMatch", { query })}</CardNote> : null}
                {unavailable
                    ? null
                    : rows.map((row) => {
                          const copy = institutionCopy(t, language, row);
                          const busy = busyId === row.id;
                          return (
                              <LinkRow
                                  detail={copy.detail}
                                  key={row.id}
                                  leading={row.catchAll ? undefined : <InstitutionLogo logo={row.logo} />}
                                  noChevron={busy}
                                  onPress={() => {
                                      if (bankLink.busy) {
                                          return;
                                      }
                                      // Otherwise iOS hands focus back to the field when the result sheet closes.
                                      Keyboard.dismiss();
                                      setTapped(row.id);
                                      bankLink.link(row, repair);
                                  }}
                                  title={copy.title}
                                  value={busy && place !== "page" ? t("settings.banks.entry.busy") : undefined}
                              />
                          );
                      })}
                {offerManual ? (
                    <CardAction
                        label={t("settings.banks.search.manual")}
                        onPress={() => {
                            if (bankLink.busy) {
                                return;
                            }
                            onLeave?.();
                            createAccount();
                        }}
                    />
                ) : null}
            </SettingsCard>
            {kept}
        </BankFrame>
    );
}

function CardNote({ children }: { children: string }) {
    return <Text className="text-foreground text-subtitle font-sans-semibold py-3">{children}</Text>;
}

const GRID_BANKS = {
    CA: ["RBC", "Scotiabank", "TD Bank"],
    US: ["Bank of America", "Wells Fargo", "Capital One", "Citi", "American Express", "U.S. Bank", "SoFi"],
} as const;

/** The link sheet, by a bank's name or empty. Each tile only types the name into its search. */
function LinkAnother({ accounts }: { accounts: readonly LinkedBankAccount[] }) {
    const t = useTranslation();
    const router = usePageRouter();
    const colors = useColors();
    const region = useRegionCode();
    const consent = useBankConsent();
    const linked = new Set(accounts.map((account) => resolveInstitutionDomain(merchantKey(account.institution))));
    const banks: readonly string[] = region?.toUpperCase() === "CA" ? GRID_BANKS.CA : GRID_BANKS.US;
    const items = banks
        .filter((bank) => !linked.has(resolveInstitutionDomain(merchantKey(bank))))
        .map((bank) => ({
            id: bank,
            label: bank,
            logo: <BankLogo institution={bank} />,
            onPress: () => router.push({ params: { q: bank }, pathname: BANK_LINK_ROUTE }),
        }));
    return (
        <SettingsCard {...consent} title={t("settings.banks.linkAnother")}>
            <LogoGrid
                items={[
                    ...items,
                    {
                        id: "more",
                        label: t("settings.banks.seeMore"),
                        logo: (
                            <LogoTile background={colors.border}>
                                <HugeiconsIcon
                                    color={colors.foreground}
                                    icon={MoreHorizontalIcon}
                                    size={20}
                                    strokeWidth={2.4}
                                />
                            </LogoTile>
                        ),
                        onPress: () => router.push(BANK_LINK_ROUTE),
                    },
                ]}
            />
        </SettingsCard>
    );
}

function BanksHeader({ groups }: { groups: readonly InstitutionGroup<LinkedBankAccount>[] }) {
    const t = useTranslation();
    const { language } = useLanguage();
    const now = useNow();
    const [first, ...others] = groups;
    if (first === undefined) {
        return null;
    }
    if (others.length > 0) {
        return (
            <AreaPicture
                art={
                    <LogoStack
                        logos={groups.slice(0, 3).map(({ institution }) => ({
                            id: institution,
                            logo: <BankLogo institution={institution} size={PICTURE} />,
                        }))}
                        size={PICTURE}
                    />
                }
                caption={groups.map(({ institution }) => institution).join(", ")}
                title={t("accounts.census", {
                    count: groups.reduce((count, group) => count + group.accounts.length, 0),
                })}
            />
        );
    }
    const { accounts, institution, linkedAt } = first;
    const total = bankTotal(accounts);
    if (total !== null) {
        return (
            <AreaAmount
                amount={total.amount}
                art={<BankLogo institution={institution} size={BESIDE_AMOUNT} />}
                caption={t("settings.banks.balanceIn", {
                    bank: institution,
                    when: dayInWords(total.asOf, now, t, language),
                })}
                code={total.currency}
            />
        );
    }
    return (
        <AreaPicture
            art={<BankLogo institution={institution} />}
            caption={
                accounts.every(({ status }) => status === "disconnected")
                    ? t("settings.banks.ended")
                    : t("settings.banks.linkedOn", { date: formatSentenceDate(new Date(linkedAt), language) })
            }
            title={institution}
        />
    );
}

export function BanksList({ accounts, kept }: { accounts: readonly LinkedBankAccount[]; kept?: ReactNode }) {
    const t = useTranslation();
    const router = usePageRouter();
    const groups = byInstitution(accounts);
    const working = accounts.every((account) => account.status === "active");
    const hidden = useSetting("hideAmounts");

    return (
        <AmountsHiddenContext value={hidden}>
            <BankFrame header={<BanksHeader groups={groups} />} title={t("settings.banks.title")}>
                {groups.map((group) => (
                    <BankCard group={group} key={group.institution} only={groups.length === 1} />
                ))}
                {working ? (
                    <LinkAnother accounts={accounts} />
                ) : (
                    <SettingsCard>
                        <CardAction
                            label={t("settings.banks.linkAnother")}
                            onPress={() => router.push(BANK_LINK_ROUTE)}
                        />
                    </SettingsCard>
                )}
                {kept}
            </BankFrame>
        </AmountsHiddenContext>
    );
}

/** One bank's accounts, and what each one that stopped needs. `only` when the page's header is about this bank. */
function BankCard({ group, only }: { group: InstitutionGroup<LinkedBankAccount>; only: boolean }) {
    const t = useTranslation();
    const router = usePageRouter();
    const { language } = useLanguage();
    const { accounts, institution, linkedAt } = group;
    const total = only && bankTotal(accounts) !== null;
    const ended = accounts.some(({ status }) => status === "disconnected");
    const feeding = accounts.some(({ status }) => status !== "disconnected");
    const linkedOn = t("settings.banks.linkedOn", { date: formatSentenceDate(new Date(linkedAt), language) });
    let title = only ? undefined : institution;
    if (total) {
        title = t("settings.banks.detail.linked");
    }
    const footer = [ended ? t("settings.banks.endedHelp") : null, feeding ? t("settings.banks.footer") : null].filter(
        (line) => line !== null
    );

    return (
        <SettingsCard
            accessory={only ? undefined : <Text className="text-muted text-caption">{linkedOn}</Text>}
            footer={footer.join("\n\n")}
            title={title}
        >
            {accounts.map((account) => (
                <Fragment key={account.id}>
                    <BankAccountRow account={account} total={total} />
                    {account.status === "relink" ? (
                        <CardAction
                            label={t("settings.banks.signInAgain")}
                            onPress={() =>
                                router.push({
                                    params: { q: institution, repair: account.id },
                                    pathname: BANK_LINK_ROUTE,
                                })
                            }
                        />
                    ) : null}
                </Fragment>
            ))}
        </SettingsCard>
    );
}

/** `figureAt` dates the balance beside it, which can be older than the last pull. */
export function useBankRowDetail(account: LinkedBankAccount, figureAt?: number): string {
    const at = figureAt ?? account.pulledAt;
    const t = useTranslation();
    const now = useNow();
    const { language } = useLanguage();
    const status = bankStatusLine(t, account, language);
    if (status !== null) {
        return status;
    }
    const pulled =
        at === null
            ? t("settings.banks.notPulled")
            : t("settings.banks.pulledAt", { when: dayInWords(at, now, t, language) });
    return `${kindLabel(t, account.kind)} · ${pulled}`;
}

/** `total` when the header already says how fresh every figure is. */
function BankAccountRow({ account, total }: { account: LinkedBankAccount; total: boolean }) {
    const t = useTranslation();
    const router = usePageRouter();
    const { language } = useLanguage();
    const { showCents } = useDisplaySettings().state;
    const hidden = useContext(AmountsHiddenContext);
    const { balance, id, institution, kind } = account;
    // A figure from before the bank stopped answering would read as today's.
    const shown = account.status === "active" ? balance : null;
    const status = useBankRowDetail(account, shown?.asOf);
    const title = accountTitle(account);
    const detail = total ? kindLabel(t, kind) : status;
    let value: string | undefined;
    if (shown !== null) {
        value = hidden
            ? maskedAmount(shown.currency)
            : formatSignedAmount(bankAmount(shown), shown.currency, showCents, language);
    }
    return (
        <LinkRow
            accessibilityLabel={
                value !== undefined && hidden ? `${title}, ${detail}, ${t("log.amounts.hidden")}` : undefined
            }
            detail={detail}
            leading={<BankLogo institution={institution} size={CONNECTION_ROW_LOGO} />}
            onPress={() => router.push({ params: { id }, pathname: "/settings/integrations/banks/account" })}
            title={title}
            value={value}
            valueTone="strong"
        />
    );
}
