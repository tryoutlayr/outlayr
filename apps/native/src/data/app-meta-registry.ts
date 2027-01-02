import * as Schema from "effect/Schema";

import { analyticsOnByDefault } from "@/domain/analytics-consent";
import { AutomaticLedger } from "@/domain/automatic-entries";
import { BankEmailGuideText } from "@/domain/bank-email-guide";
import { Selection, ToolId } from "@/domain/explore";
import { INSTALLMENT_REMINDERS_DEFAULT } from "@/domain/installment-reminder";
import {
    AutologAccess,
    AutologNudge,
    AutologUsage,
    BitText,
    BoolText,
    CountText,
    FavouriteCurrenciesText,
    FileImportRecord,
    LastWalletEntry,
    MerchantBook,
    AppImportRecord,
    NotificationText,
    NumberText,
    PendingWrite,
    NotificationDebt,
    PendingWriteLedgerEntry,
    RepricedSubscription,
    StampedIds,
    WalletCard,
} from "@/domain/meta-values";
import { DEFAULT_CURRENCY } from "@/domain/money";
import { MoneyGoal } from "@/domain/money-goal";
import { AccountPick } from "@/domain/onboarding-accounts";
import { OnboardingArm } from "@/domain/onboarding-arm";
import { OnboardingPath } from "@/domain/onboarding-path";
import { NO_PICKS, OnboardingPicks } from "@/domain/onboarding-picks";
import { SyncLimit } from "@/domain/sync-limit";
import { firstLocale } from "@/i18n/device-language";
import { DEFAULT_ACCENT_VALUE } from "@/lib/accent-options";

type SyncScope = "device" | "synced";

type TextCodec = Schema.Codec<unknown, string>;

interface ValueEntry {
    readonly default: unknown;
    readonly schema: TextCodec;
    readonly scope: SyncScope;
}

interface ListEntry {
    readonly elements: Schema.Codec<unknown, unknown>;
    readonly scope: SyncScope;
}

export type MetaEntry = ListEntry | ValueEntry;

type DefaultsFit<R> = {
    readonly [K in keyof R]: R[K] extends { readonly schema: infer S extends TextCodec }
        ? { readonly default: S["Type"] | null }
        : unknown;
};

const defineMeta = <const R extends Readonly<Record<string, MetaEntry>>>(registry: R & DefaultsFit<R>): R => registry;

const TIP_NAMES = Schema.Literals(["voice", "autolog", "balance_check"]);
export type LogTip = typeof TIP_NAMES.Type;

/** Keys a person chooses, not app bookkeeping. `walletCards` maps each Apple Pay card to an account. */
const SETTINGS = defineMeta({
    accentColor: { default: DEFAULT_ACCENT_VALUE, schema: NumberText, scope: "synced" },
    accountsByHand: { default: false, schema: BoolText, scope: "synced" },
    aiConsentPlanScan: { default: false, schema: BoolText, scope: "device" },
    aiConsentV2: { default: false, schema: BoolText, scope: "device" },
    aiEnrichment: { default: true, schema: BoolText, scope: "synced" },
    animatedCharts: { default: true, schema: BoolText, scope: "synced" },
    // Device-local with `colorScheme` and `numberEntryType`: each suits the device it was chosen on.
    balancesView: { default: 0, schema: NumberText, scope: "device" },
    biometricLock: { default: false, schema: BoolText, scope: "device" },
    budgetViewStyle: { default: true, schema: BoolText, scope: "synced" },
    categorySuggestions: { default: true, schema: BoolText, scope: "synced" },
    colorScheme: { default: 0, schema: NumberText, scope: "device" },
    confetti: { default: false, schema: BoolText, scope: "synced" },
    currency: { default: DEFAULT_CURRENCY, schema: Schema.String, scope: "synced" },
    firstDayOfMonth: { default: 1, schema: NumberText, scope: "synced" },
    firstWeekday: { default: 1, schema: NumberText, scope: "synced" },
    groundedLookup: { default: true, schema: BoolText, scope: "synced" },
    haptics: { default: 1, schema: NumberText, scope: "synced" },
    hideAmounts: { default: false, schema: BoolText, scope: "device" },
    incomeTracking: { default: true, schema: BoolText, scope: "synced" },
    installmentsByMonth: { default: false, schema: BoolText, scope: "synced" },
    installmentReminders: { default: INSTALLMENT_REMINDERS_DEFAULT, schema: BoolText, scope: "device" },
    insightsMeasure: { default: 1, schema: NumberText, scope: "synced" },
    insightsTimeFrame: { default: 1, schema: NumberText, scope: "synced" },
    logInsightsTimeFrame: { default: 2, schema: NumberText, scope: "synced" },
    logInsightsType: { default: 1, schema: NumberText, scope: "synced" },
    logViewLineGraph: { default: true, schema: BoolText, scope: "synced" },
    // Null until the onboarding goal step, so a returning ledger can tell it was never answered.
    moneyGoal: { default: null, schema: MoneyGoal, scope: "synced" },
    newYearBannerClosedAt: { default: 0, schema: NumberText, scope: "device" },
    notificationHour: { default: 8, schema: NumberText, scope: "device" },
    notificationMinute: { default: 0, schema: NumberText, scope: "device" },
    notificationOption: { default: 1, schema: NumberText, scope: "device" },
    numberEntryType: { default: 2, schema: NumberText, scope: "device" },
    // Asked once: Runway then offers a single paycheck instead of a schedule.
    payVaries: { default: false, schema: BoolText, scope: "device" },
    paymentAlerts: { default: false, schema: BoolText, scope: "device" },
    privacyNoticeSeen: { default: 0, schema: NumberText, scope: "device" },
    // Epoch ms of the first Pro purchase: dates month one for the setup checklist and its two reminders.
    proSetupStartedAt: { default: 0, schema: NumberText, scope: "device" },
    recapOfferSeen: { default: 0, schema: NumberText, scope: "device" },
    runwayAccounts: {
        default: {},
        schema: Schema.fromJsonString(Schema.Record(Schema.String, Schema.Boolean)),
        scope: "device",
    },
    runwayGoals: { default: false, schema: BoolText, scope: "device" },
    secondEntryNudgeArmedAt: { default: 0, schema: NumberText, scope: "device" },
    secondEntryNudgeSavedAt: { default: 0, schema: NumberText, scope: "device" },
    sentenceCoachSeen: { default: false, schema: BoolText, scope: "device" },
    shareAnalytics: {
        default: analyticsOnByDefault(firstLocale()?.regionCode),
        schema: BoolText,
        scope: "device",
    },
    shareCrashReports: { default: true, schema: BoolText, scope: "device" },
    showCents: { default: true, schema: BoolText, scope: "synced" },
    showNotifications: { default: false, schema: BoolText, scope: "device" },
    showUpcoming: { default: true, schema: BoolText, scope: "synced" },
    showUpcomingSoon: { default: false, schema: BoolText, scope: "synced" },
    subscriptionReminders: { default: false, schema: BoolText, scope: "device" },
    swapTimeLabel: { default: false, schema: BoolText, scope: "synced" },
    termsNoticeSeen: { default: 0, schema: NumberText, scope: "device" },
    use24HourClock: { default: false, schema: BoolText, scope: "synced" },
    walletCards: { elements: WalletCard, scope: "device" },
    weeklyRecap: { default: true, schema: BoolText, scope: "device" },
    yearSheetSeen: { default: 0, schema: NumberText, scope: "device" },
});

const BOOKKEEPING = defineMeta({
    // The person chose to keep forwarding by hand, so the first email stops offering a rule.
    bankEmailByHand: { default: false, schema: BoolText, scope: "device" },
    // The web app reads and writes it too, so a guide started on one can finish on the other.
    bankEmailGuide: { default: null, schema: BankEmailGuideText, scope: "synced" },
    shortReminders: {
        elements: Schema.Struct({ bill: Schema.String, day: Schema.String, fireAt: Schema.Finite }),
        scope: "device",
    },
    oriTodayDismissed: { elements: Schema.Struct({ key: Schema.String, until: Schema.Finite }), scope: "device" },
    exploreDismissed: { elements: ToolId, scope: "device" },
    explorePins: { default: null, schema: Schema.fromJsonString(Schema.Array(ToolId)), scope: "device" },
    exploreSelection: { default: null, schema: Schema.fromJsonString(Selection), scope: "device" },
    exploreVisits: {
        default: null,
        schema: Schema.fromJsonString(Schema.Record(Schema.String, Schema.Number)),
        scope: "device",
    },
    accountDeferred: { default: false, schema: BoolText, scope: "device" },
    accountOfferHeld: { default: false, schema: BoolText, scope: "device" },
    // A fresh install holds the free cap until the store answers; a stored answer outlives going offline.
    autologAccess: { default: "pending", schema: AutologAccess, scope: "device" },
    autologNudge: { default: null, schema: Schema.fromJsonString(AutologNudge), scope: "device" },
    automaticEntries: { default: null, schema: Schema.fromJsonString(AutomaticLedger), scope: "device" },
    autologUsage: { default: {}, schema: Schema.fromJsonString(AutologUsage), scope: "device" },
    autologWaiting: { elements: PendingWrite, scope: "device" },
    categoryLanguage: { default: null, schema: Schema.String, scope: "device" },
    csvImport: { default: null, schema: Schema.fromJsonString(FileImportRecord), scope: "device" },
    // `bootstrap` seeds `currency` unconditionally, so only this tells a chosen code from the default.
    currencyChosen: { default: false, schema: BoolText, scope: "synced" },
    dayZone: { default: null, schema: Schema.String, scope: "device" },
    dismissedPaydays: { elements: Schema.String, scope: "synced" },
    dismissedSubscriptions: { elements: Schema.String, scope: "synced" },
    notificationDebts: { elements: NotificationDebt, scope: "device" },
    // Days confirmed as "Nothing spent", as `YYYY-MM-DD` in the ledger's zone.
    nothingSpentDays: { elements: Schema.String, scope: "synced" },
    // When this ledger was put into its account on purpose, by adopting it or restoring a backup. An account that was
    // erased before that takes the older rows, instead of refusing them as leftovers.
    broughtAt: { default: null, schema: NumberText, scope: "device" },
    // The erase whose clean up is still owed, beside the photo files, which go one by one.
    eraseResidue: { default: 0, schema: NumberText, scope: "device" },
    // Photo files an erase left without a row.
    erasedPhotos: { elements: Schema.String, scope: "device" },
    // `erasedSeen` on this phone's own clock, which is what its captures are dated by.
    erasedHere: { default: 0, schema: NumberText, scope: "device" },
    // The last erase of the account this device has heard of, on the server's clock.
    erasedSeen: { default: 0, schema: NumberText, scope: "device" },
    // The last erase of everything asked for here, on this phone's own clock.
    wipedAt: { default: 0, schema: NumberText, scope: "device" },
    // Once per joined ledger: `dropped-changes.ts` has queued what an earlier build dropped at sign-out.
    droppedChangesQueued: { default: false, schema: BitText, scope: "device" },
    enrichmentOutbox: { elements: Schema.String, scope: "device" },
    favouriteCurrencies: { default: [], schema: FavouriteCurrenciesText, scope: "device" },
    firstLaunch: { default: false, schema: BoolText, scope: "device" },
    firstWeekDismissed: { default: false, schema: BoolText, scope: "device" },
    // The account that said yes to syncing a free ledger; one in the EEA or UK reconciles only once it is named here.
    // A subject, not a flag, so the next account is asked. Older builds stored "true": see `saidYesToFreeSync`.
    freeSyncOptIn: { default: null, schema: Schema.String, scope: "device" },
    // One ask per account, or the sheet returns for whoever signs in next after a swipe.
    freeSyncSheetSeen: { default: false, schema: BoolText, scope: "device" },
    heardFromDue: { default: false, schema: BoolText, scope: "device" },
    // The zone days count in, which old builds' `timeZone` mirror must not overwrite.
    homeTimeZone: { default: null, schema: Schema.String, scope: "synced" },
    lastRatesPullAt: { default: null, schema: NumberText, scope: "device" },
    lastTransactionAccount: { default: null, schema: Schema.String, scope: "device" },
    lastTransferFeeCategory: { default: null, schema: Schema.String, scope: "device" },
    lastWalletEntry: { default: null, schema: Schema.fromJsonString(LastWalletEntry), scope: "device" },
    // Epoch ms of the last paywall or free-plan limit, so the review ask can wait a day.
    limitHitAt: { default: 0, schema: NumberText, scope: "device" },
    // Holds the account subject, not a flag, so signing into a different account asks again.
    ledgerAdoption: { default: null, schema: Schema.String, scope: "device" },
    logoBackfillRetries: { default: {}, schema: Schema.fromJsonString(StampedIds), scope: "device" },
    logoCandidates: { default: {}, schema: Schema.fromJsonString(StampedIds), scope: "device" },
    logoDismissals: { elements: Schema.String, scope: "device" },
    logoPlates: { default: false, schema: BitText, scope: "device" },
    merchantBook: { default: {}, schema: Schema.fromJsonString(MerchantBook), scope: "device" },
    // Device-local: undo must not delete another device's rows.
    moneyManagerImport: {
        default: null,
        schema: Schema.fromJsonString(AppImportRecord),
        scope: "device",
    },
    notificationTexts: { elements: NotificationText, scope: "device" },
    paywallSeen: { default: false, schema: BoolText, scope: "device" },
    // `firstLaunch` cannot stand in: bootstrap writes it before any screen exists.
    // Unset for installs that finished the first run before the experiment, so its extras never reach them.
    onboardingArm: { default: null, schema: OnboardingArm, scope: "device" },
    // The steps open above the welcome screen. A relaunch and the remount after a sign-in both rebuild them.
    onboardingPath: { default: [], schema: Schema.fromJsonString(OnboardingPath), scope: "device" },
    // Answers only the Ori first run asks for, kept so a relaunch or an edit from the plan finds them.
    onboardingPicks: { default: NO_PICKS, schema: Schema.fromJsonString(OnboardingPicks), scope: "device" },
    proTutorialDue: { default: false, schema: BoolText, scope: "device" },
    proTutorialSeen: { default: false, schema: BoolText, scope: "device" },
    onboardingComplete: { default: false, schema: BoolText, scope: "device" },
    onboardingGateMigrated: { default: false, schema: BoolText, scope: "device" },
    // Accounts picked in onboarding past the free caps; Pro bought on the onboarding offer creates them.
    onboardingWaitingAccounts: { elements: AccountPick, scope: "device" },
    pdfImport: { default: null, schema: Schema.fromJsonString(FileImportRecord), scope: "device" },
    // Written in the same SQLite transaction as the row it records, so a replayed queue file never logs twice.
    pendingWriteLedger: { elements: PendingWriteLedgerEntry, scope: "device" },
    // The guest last seen here, whose chats with Ori move to the account they sign in to.
    oriGuest: { default: null, schema: Schema.String, scope: "device" },
    // People who erased their chats with Ori, until the server did it. `before` is `askedAt` on the server's clock.
    oriChatErasures: {
        elements: Schema.Struct({
            askedAt: Schema.Finite,
            before: Schema.NullOr(Schema.Finite),
            /** While what is not a chat is still to erase too, which no pull may run before. */
            everything: Schema.optional(Schema.Boolean),
            guestId: Schema.optional(Schema.String),
            userId: Schema.String,
        }),
        scope: "device",
    },
    // Guests whose ledger was replaced by the account's. The server erases their chats when that account asks.
    oriGuestRemovals: {
        elements: Schema.Struct({ accountId: Schema.String, guestId: Schema.String }),
        scope: "device",
    },
    // Only the maker may push an empty profile, or a second phone's default overwrites its currency.
    profileMadeHere: { default: false, schema: BoolText, scope: "device" },
    recurrenceRepaired: { default: false, schema: BoolText, scope: "device" },
    referralRewardSeen: { default: 0, schema: NumberText, scope: "device" },
    reminderAsked: { default: false, schema: BoolText, scope: "device" },
    reminderChosen: { default: false, schema: BoolText, scope: "device" },
    regularsOfferDismissed: { default: false, schema: BoolText, scope: "device" },
    repricedSubscriptions: { elements: RepricedSubscription, scope: "device" },
    reviewPending: { default: false, schema: BitText, scope: "device" },
    // Once per ledger and account: `starting-categories.ts` has given the account the ones it never held.
    startingCategoriesSettled: { default: false, schema: BoolText, scope: "device" },
    syncAccountSubject: { default: null, schema: Schema.String, scope: "device" },
    // Zero when missing: re-applying a change is a no-op, skipping one is silent data loss.
    syncCursor: { default: 0, schema: CountText, scope: "device" },
    // Breaks same-millisecond write ties, so it must stay device-local or every device gets the same one.
    syncDeviceId: { default: null, schema: Schema.String, scope: "device" },
    // Accounts whose deletion completed on this phone, kept in Personal. Nobody else owns the ledgers they left here.
    deletedAccounts: { elements: Schema.String, scope: "device" },
    // The outbox triggers read it, so a ledger that never syncs never queues a row. One that did keeps queueing.
    syncEnabled: { default: false, schema: BitText, scope: "device" },
    // Set when the server refused a batch over the free plan; cleared by the next push that lands.
    syncHeldByLimit: { default: null, schema: SyncLimit, scope: "device" },
    // By account: the Log's "Sync is off" row was offered, or answered there or with the switch in Settings. Changing
    // accounts must not clear it, since an answer holds for as long as the app stays on this phone.
    syncOffNotice: {
        default: {},
        schema: Schema.fromJsonString(Schema.Record(Schema.String, Schema.Literals(["offered", "answered"]))),
        scope: "device",
    },
    // Set when signing out turned sync off, so the same account turns it back on. The switch in Settings never sets it.
    syncPausedBySignOut: { default: false, schema: BitText, scope: "device" },
    // Set when the server refused a pass for a dead session; cleared by the next clean pass.
    syncSignedOut: { default: false, schema: BitText, scope: "device" },
    // Comma-separated table names; deleted when the re-read completes.
    syncReread: { default: null, schema: Schema.String, scope: "device" },
    syncRestoresReread: { default: false, schema: BitText, scope: "device" },
    syncedAt: { default: null, schema: NumberText, scope: "device" },
    timeZone: { default: null, schema: Schema.String, scope: "synced" },
    timeZoneMirrored: { default: null, schema: Schema.String, scope: "device" },
    tipsDone: { elements: TIP_NAMES, scope: "device" },
    tipsFirstDictated: { default: false, schema: BoolText, scope: "device" },
    // Epoch ms of the first hand-saved entry, which starts the three daily Log tips.
    tipsStartedAt: { default: 0, schema: NumberText, scope: "device" },
    travelZoneDismissed: { default: null, schema: Schema.String, scope: "device" },
    // Epoch ms, mirrored from the App Group on foreground.
    walletLastRunAt: { default: null, schema: NumberText, scope: "device" },
    walletShortcutAdded: { default: false, schema: BitText, scope: "device" },
});

export const META = { ...SETTINGS, ...BOOKKEEPING };

type ValueOf<E> = E extends { readonly elements: infer S extends Schema.Top }
    ? S["Type"][]
    : E extends { readonly default: infer D; readonly schema: infer S extends Schema.Top }
      ? S["Type"] | (D extends null ? null : never)
      : never;

type StoredOf<E> = E extends { readonly elements: infer S extends Schema.Top }
    ? readonly S["Type"][]
    : E extends { readonly schema: infer S extends Schema.Top }
      ? S["Type"]
      : never;

type NamesOf<R, A> = { [K in keyof R]: ValueOf<R[K]> extends A ? K : never }[keyof R];

export type MetaName = keyof typeof META;
export type MetaValue<K extends MetaName> = ValueOf<(typeof META)[K]>;
export type MetaStored<K extends MetaName> = StoredOf<(typeof META)[K]>;

export type SettingName = keyof typeof SETTINGS;
export type BoolSettingKey = NamesOf<typeof SETTINGS, boolean>;
export type NumberSettingKey = NamesOf<typeof SETTINGS, number>;

export const isMetaName = (name: string): name is MetaName => Object.hasOwn(META, name);

// SAFETY: `Object.keys` widens to string; `META` is a literal whose keys are the union.
export const META_NAMES = Object.keys(META) as MetaName[];
// SAFETY: as above, for `SETTINGS`.
export const SETTING_NAMES = Object.keys(SETTINGS) as SettingName[];

/** Allow-list of account-level keys: the outbox triggers and the pull both read it. */
export const SYNCED_META_NAMES: readonly MetaName[] = META_NAMES.filter((name) => META[name].scope === "synced");
