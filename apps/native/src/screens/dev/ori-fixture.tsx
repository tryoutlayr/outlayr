import type { BottomSheetModal } from "@expo/ui/community/bottom-sheet";
import { RECURRING_TYPE } from "@outlayr/money/recurrence";
import { buildRateTable } from "@outlayr/money/valuation";
import { DEVICE_ZONE } from "@outlayr/money/zoned-calendar";
import { useRouter } from "expo-router";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { Platform, View } from "react-native";
import { useSharedValue, withSequence, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { OriAnswer } from "@/components/ori/ori-answer";
import { OriBrandSheet } from "@/components/ori/ori-brand-sheet";
import type { OriInputHandle } from "@/components/ori/ori-dock";
import type { BrandHandlers } from "@/components/ori/ori-plan";
import { OriSavedSlip } from "@/components/ori/ori-saved-slip";
import type { SavedNotice } from "@/components/ori/ori-saved-slip";
import { OriScreenView } from "@/components/ori/ori-screen-view";
import type { TodayProps } from "@/components/ori/ori-today";
import { UNDO_WINDOW_MS } from "@/data/deferred-delete-registry";
import { useNow } from "@/data/use-now";
import type { Brand } from "@/domain/ori-brand";
import { readGuide } from "@/domain/ori-guide";
import type { GuideAnswer } from "@/domain/ori-guide";
import { addsAccount, brandedRows, toggled, withBrand, wornDomain } from "@/domain/ori-plan";
import type { OriPlanLedger, PlanBrands, PlanChoices, PlanRow } from "@/domain/ori-plan";
import { setupRows } from "@/domain/ori-setup";
import { oriToday } from "@/domain/ori-today";
import type { TodayCharge, Dismissal } from "@/domain/ori-today";
import { projectRunway } from "@/domain/runway";
import { localIsoDate, resolveVoiceDraft } from "@/domain/voice-entry";
import type { ResolvedVoiceDraft } from "@/domain/voice-entry";
import { suggestedVoiceFields } from "@/domain/voice-review";
import type { SuggestedVoiceFields, UnsavedWork } from "@/domain/voice-review";
import type { VoicePhase } from "@/hooks/use-voice-entry";
import { useTranslation } from "@/i18n/context";
import type { Guide, VoiceDraft, VoiceQuestion, VoiceQuote } from "@/lib/cloud-ai";
import { useOnMount, useTimers } from "@/lib/lifecycle";

export type OriFixtureState =
    | "review"
    | "amount"
    | "offtopic"
    | "unsupported"
    | "offline"
    | "nopurchase"
    | "unreadable"
    | "installments";

const PHOTO_MISS = {
    installments: "unsupported",
    nopurchase: "noPurchase",
    unreadable: "unreadable",
} as const;

const NO_SUGGESTIONS: SuggestedVoiceFields = {
    account: false,
    category: false,
    date: false,
    from: false,
    to: false,
};

const NOOP = () => undefined;

const ACCOUNTS = [{ currency: "USD", id: "acc-banesco", name: "Banesco" }];
const CATEGORIES = [{ id: "cat-comida", income: false, name: "Comida" }];
const CONTEXT = {
    accounts: ACCOUNTS,
    accountsOmitted: false,
    categories: CATEGORIES,
    categoriesOmitted: false,
    currency: "USD",
    zone: DEVICE_ZONE,
};

const accountName = (id: string) => ACCOUNTS.find((account) => account.id === id)?.name ?? null;
const categoryName = (id: string) => CATEGORIES.find((category) => category.id === id)?.name ?? null;

interface FixtureData {
    phase: VoicePhase;
    quotes: readonly VoiceQuote[] | null;
    raw: VoiceDraft | null;
    requestText: string | null;
    resolved: ResolvedVoiceDraft | null;
}

function fixtureOf(state: OriFixtureState, nowMs: number): FixtureData {
    if (state === "review") {
        const now = new Date(nowMs);
        const raw: VoiceDraft = {
            accountName: "Banesco",
            amount: 15,
            categoryName: "Comida",
            currency: "USD",
            date: localIsoDate(now),
            details: null,
            domain: null,
            income: false,
            kind: "entry",
            merchant: "Farmatodo",
            recurrence: null,
        };
        const quotes: readonly VoiceQuote[] = [
            { field: "amount", text: "15" },
            { field: "category", text: "comida" },
            { field: "merchant", text: "Farmatodo" },
        ];
        const resolved = resolveVoiceDraft({ ...CONTEXT, draft: raw, now });
        return {
            phase: { context: CONTEXT, changed: null, draft: raw, kind: "review", order: 0, quotes, receipt: null },
            quotes,
            raw,
            requestText: "Registra $15 en comida en Farmatodo",
            resolved,
        };
    }
    if (state === "amount") {
        return {
            phase: {
                guide: null,
                handoff: null,
                kind: "missed",
                miss: "amount",
                open: null,
                order: 0,
                text: "Registra… en Farmatodo",
            },
            quotes: null,
            raw: null,
            requestText: "Registra… en Farmatodo",
            resolved: null,
        };
    }
    if (state === "offtopic") {
        return {
            phase: {
                guide: null,
                handoff: null,
                kind: "missed",
                miss: "offTopic",
                open: null,
                order: 0,
                text: "Escríbeme un código en Python",
            },
            quotes: null,
            raw: null,
            requestText: "Escríbeme un código en Python",
            resolved: null,
        };
    }
    if (state === "unsupported") {
        return {
            phase: {
                guide: null,
                handoff: null,
                kind: "missed",
                miss: "unsupported",
                open: null,
                order: 0,
                text: "Cierra mi sesión",
            },
            quotes: null,
            raw: null,
            requestText: "Cierra mi sesión",
            resolved: null,
        };
    }
    if (state === "installments" || state === "nopurchase" || state === "unreadable") {
        return {
            phase: {
                guide: null,
                handoff: state === "installments" ? state : null,
                kind: "missed",
                miss: PHOTO_MISS[state],
                open: null,
                order: 0,
                text: "",
            },
            quotes: null,
            raw: null,
            requestText: "Lee esta imagen",
            resolved: null,
        };
    }
    return {
        phase: {
            kind: "failed",
            reason: "offline",
            transcript: "Registra $15 en comida en Farmatodo",
        },
        quotes: null,
        raw: null,
        requestText: "Registra $15 en comida en Farmatodo",
        resolved: null,
    };
}

const SPOKEN = "Registra $15 en comida en Farmatodo";
const FIXED = "Pagué con Banesco";
const WORD_MS = 260;
const THINK_MS = 1100;

type FlowStep = "listening" | "thinking" | "review";

/** The whole request without a session: words arrive, Ori thinks, the card fills in. The mic starts a correction. */
function useOriFlow(nowMs: number) {
    const timers = useTimers();
    const level = useSharedValue(0);
    const [flow, setFlow] = useState<{ partial: string; round: number; step: FlowStep }>({
        partial: "",
        round: 0,
        step: "listening",
    });
    const listen = (round: number) => {
        const words = (round === 0 ? SPOKEN : FIXED).split(" ");
        setFlow({ partial: "", round, step: "listening" });
        for (const [index] of words.entries()) {
            timers.after(700 + index * WORD_MS, () => {
                level.set(withSequence(withTiming(0.9, { duration: 90 }), withTiming(0.2, { duration: 150 })));
                setFlow({ partial: words.slice(0, index + 1).join(" "), round, step: "listening" });
            });
        }
        const said = 700 + words.length * WORD_MS + 300;
        timers.after(said, () => setFlow({ partial: "", round, step: "thinking" }));
        timers.after(said + THINK_MS, () => setFlow({ partial: "", round, step: "review" }));
    };
    useOnMount(() => {
        listen(0);
        return undefined;
    });
    const review = fixtureOf("review", nowMs);
    const fixed = flow.round > 0;
    const original = review.resolved?.kind === "entry" ? { ...review.resolved, accountId: null } : null;
    const quotes: readonly VoiceQuote[] | null = fixed ? [{ field: "account", text: "Banesco" }] : review.quotes;
    const said = fixed ? FIXED : SPOKEN;
    const answered: VoicePhase =
        review.phase.kind === "review"
            ? { ...review.phase, changed: fixed ? ["accountName"] : null, order: flow.round, quotes }
            : review.phase;
    const phases = {
        listening: { kind: "listening" },
        review: answered,
        thinking: { kind: "sending", text: said },
    } as const satisfies Record<FlowStep, VoicePhase>;
    return {
        draft: fixed ? review.resolved : original,
        level,
        listen: () => listen(flow.round + 1),
        partial: flow.partial,
        phase: phases[flow.step],
        requestText: fixed && flow.step !== "review" ? SPOKEN : said,
        waitingDraft: fixed ? original : null,
    };
}

const NO_BRANDS: BrandHandlers = { onChoose: NOOP, onPick: NOOP };
const NOTHING_UNSAVED = { count: 0, next: null };

const cardIn = (draft: ResolvedVoiceDraft | null): UnsavedWork | null =>
    draft === null ? null : { draft, kind: "card" };

function OriFixtureScreen({
    answer = null,
    data,
    flow,
    from,
    guide = null,
    onToggle = NOOP,
    plan = null,
    planBrands = NO_BRANDS,
    today,
    overlay,
}: {
    answer?: ReactNode;
    data: Omit<FixtureData, "raw" | "quotes"> & { suggestions: SuggestedVoiceFields };
    flow?: ReturnType<typeof useOriFlow>;
    from?: "add" | "notice";
    guide?: GuideAnswer | null;
    onToggle?: (key: string) => void;
    plan?: UnsavedWork | null;
    planBrands?: BrandHandlers;
    today?: TodayProps;
    overlay?: ReactNode;
}) {
    const t = useTranslation();
    // On iOS the real screen is a modal card, which already starts below the status bar.
    const { top } = useSafeAreaInsets();
    const inputRef = useRef<OriInputHandle | null>(null);
    const still = useSharedValue(0);
    const [inputText, setInputText] = useState("");
    const examples = [
        t("voice.hint.fallback"),
        t("guide.example.question"),
        t("guide.example.change"),
        t("guide.example.account"),
        t("guide.example.guide"),
    ];
    const asks = data.resolved?.kind === "entry" && data.resolved.accountId === null;
    return (
        <View className="bg-background flex-1" style={{ paddingTop: Platform.OS === "ios" ? top : 0 }}>
            <OriScreenView
                accountName={accountName}
                asksAccount
                answer={answer}
                categoryName={categoryName}
                entitled
                examples={examples}
                origin={{ from }}
                fromName={null}
                guide={guide}
                inputRef={inputRef}
                inputText={inputText}
                level={flow?.level ?? still}
                merchantMark={null}
                onAttach={NOOP}
                onClose={NOOP}
                onCancel={NOOP}
                onEditAccount={NOOP}
                onEditAmount={NOOP}
                onEditCategory={NOOP}
                onEditDate={NOOP}
                onEditDetails={NOOP}
                onEditFrom={NOOP}
                onEditMerchant={NOOP}
                onEditSchedule={NOOP}
                onEditTo={NOOP}
                onExample={NOOP}
                onFixText={(text) => {
                    setInputText(text);
                    inputRef.current?.focus();
                }}
                onInputChange={setInputText}
                onInputFocus={NOOP}
                onListenAgain={NOOP}
                onManual={NOOP}
                onPlan={NOOP}
                onOpen={NOOP}
                onOpenAgain={null}
                onOpenUnsaved={NOOP}
                onRetrySame={NOOP}
                onSave={NOOP}
                onSeePro={NOOP}
                onSend={NOOP}
                onSettings={NOOP}
                onStartListening={flow?.listen ?? NOOP}
                onStop={NOOP}
                onPressPlanRow={onToggle}
                planBrands={planBrands}
                partial={flow?.partial}
                question={
                    asks
                        ? {
                              choices: ["Banesco", "Zelle"].map((label) => ({ label, onPress: NOOP })),
                              prompt: t("voice.ask.payment"),
                          }
                        : null
                }
                phase={data.phase}
                photo={null}
                requestText={data.requestText}
                shown={plan ?? cardIn(data.phase.kind === "review" ? data.resolved : null)}
                suggestions={data.suggestions}
                toName={null}
                today={today}
                overlay={overlay}
                unsaved={NOTHING_UNSAVED}
                waiting={cardIn(data.phase.kind === "review" ? null : (flow?.waitingDraft ?? null))}
                zone={DEVICE_ZONE}
            />
        </View>
    );
}

/** As she waits after Ask Ori. */
export function OriOpeningFixture() {
    const phase: VoicePhase = { kind: "idle" };
    return (
        <OriFixtureScreen data={{ phase, requestText: null, resolved: null, suggestions: NO_SUGGESTIONS }} from="add" />
    );
}

const january = (day: number) => new Date(2027, 0, day);

export function OriTodayFixture({ mode }: { mode: "short" | "math" | "notice" | "quiet" | "clear" }) {
    const [dismissals, setDismissals] = useState<Dismissal[]>([]);
    const [slip, setSlip] = useState<SavedNotice | null>(null);
    const now = january(12);
    const currency = "USD";
    const account = "Everyday";
    const urgent = mode === "short" || mode === "math" || mode === "notice";
    const charge = (name: string, amount: number, day: number): TodayCharge => ({
        account,
        amount,
        currency,
        date: january(day),
        feeId: null,
        first: true,
        name,
        bill: {
            date: january(day),
            feeUpdatedAt: null,
            id: name,
            recurringEndDate: null,
            recurringType: RECURRING_TYPE.monthly,
            updatedAt: now,
        },
    });
    const next = mode === "quiet" ? charge("Spotify", 11.99, 13) : charge("Internet", 55, 25);
    const charges = urgent ? [charge("Netflix", 15.99, 13), charge("Rent", 850, 14)] : [next];
    const runway = projectRunway({
        accounts: [{ id: account, name: account, balance: 640 }],
        currency,
        dues: [],
        goals: [],
        goalsOn: false,
        loans: [],
        now,
        overrides: {},
        rates: buildRateTable([]),
        zone: DEVICE_ZONE,
        transfers: [],
        transactions: [...charges, ...(urgent ? [charge("Salary", 2000, 15)] : [])].map((item) => ({
            accountId: account,
            amount: item.amount,
            category: null,
            currency,
            date: item.date,
            id: item.name,
            income: item.name === "Salary",
            note: item.name,
            recurringAnchorDay: null,
            recurringCoefficient: 1,
            recurringType: item.bill.recurringType,
        })),
    });
    const result = oriToday({
        about: mode === "notice" && !dismissals.length ? { kind: "short" } : undefined,
        budgets: urgent
            ? [
                  {
                      amount: 400,
                      carry: 0,
                      currency,
                      id: "food",
                      main: false,
                      name: "Groceries",
                      spent: 348,
                      updatedAt: now,
                      window: { start: january(1), end: january(32) },
                  },
              ]
            : [],
        charges,
        dismissals,
        dues: [],
        firstWeekday: 2,
        now,
        runway,
        scheduled: true,
        zone: DEVICE_ZONE,
        recap:
            mode === "quiet"
                ? {
                      entries: 8,
                      spent: 312,
                      priorSpent: 360,
                      priorEntries: 10,
                      topCategory: { name: "Groceries", amount: 126 },
                  }
                : null,
    });
    const dismiss = (item: Dismissal) => setDismissals((previous) => [...previous, item]);
    return (
        <OriFixtureScreen
            data={{ phase: { kind: "idle" }, requestText: null, resolved: null, suggestions: NO_SUGGESTIONS }}
            from={mode === "notice" ? "notice" : "add"}
            overlay={
                slip ? (
                    <OriSavedSlip
                        key={slip.title}
                        notice={slip}
                        durationMs={UNDO_WINDOW_MS}
                        onHide={() => setSlip(null)}
                    />
                ) : null
            }
            today={{
                mathOpen: mode === "math" || mode === "notice",
                noticeShown: slip !== null,
                onChange: (change, title) => {
                    if (result.kind !== "matters") {
                        return;
                    }
                    const matter = result.matters.find((item) => {
                        if (change.kind === "move") {
                            return item.kind === "short";
                        }
                        if (change.kind === "cancel") {
                            return item.kind === "charge" && item.charge.bill.id === change.bill.id;
                        }
                        return item.kind === "budget" && item.budget.id === change.budget.id;
                    });
                    if (matter) {
                        dismiss(matter.dismiss);
                        setSlip({
                            title,
                            onClosed: NOOP,
                            onUndo: () =>
                                setDismissals((previous) => previous.filter((item) => item.key !== matter.dismiss.key)),
                        });
                    }
                },
                onDismiss: dismiss,
                result,
            }}
        />
    );
}

/** Any guide by its topic, as a person with no banks and two accounts reads it. Any other word is one without steps. */
export function OriGuideFixture({ state: topic = "account" }: { state?: string }) {
    const t = useTranslation();
    // SAFETY: a topic this build does not know is what a newer server can send, and shows the closest screen.
    const asked: Guide = { screen: "search", topic: topic as Guide["topic"] };
    const guide = readGuide(asked, {
        accounts: [...ACCOUNTS, { currency: "USD", id: "acc-zinli", name: "Zinli" }],
        android: Platform.OS === "android",
        bankAlerts: false,
        banks: false,
        canExchange: false,
    });
    const text = t("guide.example.guide");
    const phase: VoicePhase = {
        guide: asked,
        handoff: null,
        kind: "missed",
        miss: "unsupported",
        open: null,
        order: 0,
        text,
    };
    return (
        <OriFixtureScreen
            data={{ phase, requestText: text, resolved: null, suggestions: NO_SUGGESTIONS }}
            guide={guide}
        />
    );
}

const PLANNED = "Gasté 40 en el taller, el taxi fueron 12 y borra el almuerzo";

function planRows(nowMs: number): PlanRow[] {
    const now = new Date(nowMs);
    const saved = {
        accountId: null,
        categoryId: null,
        currency: "USD",
        date: new Date(nowMs - 86_400_000),
        details: null,
        income: false,
        kind: "entry",
        owed: false,
    } as const;
    const review = fixtureOf("review", nowMs).resolved;
    if (review?.kind !== "entry") {
        return [];
    }
    return [
        {
            choice: null,
            key: "add",
            name: "Taller",
            problem: null,
            write: { do: "add", draft: { ...review, amount: 40, date: now, merchant: "Taller" } },
        },
        {
            choice: null,
            key: "edit",
            name: "Taxi",
            problem: null,
            write: {
                do: "edit",
                item: { ...saved, amount: 10, id: "taxi", note: "Taxi" },
                patch: { amount: 12, date: now },
            },
        },
        {
            choice: null,
            key: "delete",
            name: "Almuerzo",
            problem: null,
            write: { do: "delete", item: { ...saved, amount: 8.5, id: "lunch", note: "Almuerzo" } },
        },
        {
            choice: null,
            key: "budget",
            name: "",
            problem: null,
            write: {
                amount: 300,
                categoryId: null,
                currency: "USD",
                do: "budget",
                read: [],
                type: RECURRING_TYPE.monthly,
                was: { amount: 250, categoryId: null, currency: "USD", id: "all", type: RECURRING_TYPE.monthly },
            },
        },
        {
            choice: null,
            key: "debt",
            name: "Ana",
            problem: null,
            write: {
                accountId: null,
                amount: 50,
                categoryId: null,
                currency: "USD",
                date: now,
                details: null,
                do: "debt",
                personId: null,
                personName: "Ana",
                read: [],
                verb: "lent",
            },
        },
        {
            choice: null,
            key: "account",
            name: "Visa",
            problem: null,
            write: {
                balance: -500,
                brand: null,
                currency: "USD",
                do: "addAccount",
                kind: "liability",
                maybe: null,
                name: "Visa",
            },
        },
        {
            choice: null,
            key: "setting",
            name: "",
            problem: null,
            setting: "theme",
            write: { do: "setting", setting: "theme", value: "dark", was: "system" },
        },
        {
            choice: null,
            key: "unfiled",
            name: "Ferretería",
            problem: {
                draft: { ...review, amount: 6, categoryId: null, merchant: "Ferretería", pendingCategory: null },
                kind: "needsCategory",
            },
            write: null,
        },
        { choice: null, key: "missing", name: "Farmacia", problem: { kind: "notFound" }, write: null },
    ];
}

function ChangesFixture() {
    const nowMs = useNow();
    const [rows] = useState(() => planRows(nowMs));
    const [choices, setChoices] = useState<PlanChoices>(() => new Map());
    const phase: VoicePhase = { changed: null, context: CONTEXT, kind: "planned", order: 0, plan: [], text: PLANNED };
    return (
        <OriFixtureScreen
            data={{ phase, requestText: PLANNED, resolved: null, suggestions: NO_SUGGESTIONS }}
            onToggle={(key) => setChoices((before) => toggled(rows, before, key))}
            plan={{ choices, kind: "plan", rows }}
        />
    );
}

const NEW_ACCOUNTS = { "Bank of America": 1200, "ugly clash": 50, Zinli: 200 };
const NO_LEDGER: OriPlanLedger = {
    accounts: [],
    budgets: [],
    categoriesById: new Map(),
    currency: "USD",
    goals: [],
    items: [],
    owed: [],
    parts: new Map(),
    presets: [],
    settings: { budgetAlerts: null, currency: null, hideAmounts: null, reminders: null, theme: null },
};

/** New accounts as they are really read, with one whose brand is only a guess. Alone, it is the whole question. */
function BrandsFixture({ alone }: { alone: boolean }) {
    const rows = Object.entries(NEW_ACCOUNTS)
        .filter(([name]) => !alone || name === "ugly clash")
        .flatMap(([name, amount]) =>
            setupRows(
                { amount, currency: "USD", do: "account", how: "add", isCredit: false, matching: null, name },
                NO_LEDGER
            )
        );
    const brandRef = useRef<BottomSheetModal>(null);
    const [choices, setChoices] = useState<PlanChoices>(() => new Map());
    const [picks, setPicks] = useState<PlanBrands>(() => new Map());
    const [choosing, setChoosing] = useState<string | null>(null);
    const reading = { ledger: NO_LEDGER, locked: false, rows };
    const shown = brandedRows(reading, picks);
    const pick = (key: string | null, brand: Brand | null) => {
        if (key !== null) {
            setPicks((before) => withBrand(reading, before, key, brand));
        }
    };
    const asked = shown.filter(addsAccount).find(({ key }) => key === choosing);
    const text = Object.entries(NEW_ACCOUNTS).flat().join(" ");
    const phase: VoicePhase = { changed: null, context: CONTEXT, kind: "planned", order: 0, plan: [], text };
    return (
        <>
            <OriFixtureScreen
                data={{ phase, requestText: text, resolved: null, suggestions: NO_SUGGESTIONS }}
                onToggle={(key) => setChoices((before) => toggled(shown, before, key))}
                plan={{ choices, kind: "plan", rows: shown }}
                planBrands={{
                    onChoose: (key) => {
                        setChoosing(key);
                        brandRef.current?.present();
                    },
                    onPick: pick,
                }}
            />
            <OriBrandSheet
                current={asked === undefined ? undefined : wornDomain(asked)}
                onDismiss={() => setChoosing(null)}
                onPick={(brand) => pick(choosing, brand)}
                ref={brandRef}
            />
        </>
    );
}

export function OriPlanFixture({ state }: { state?: string }) {
    return state === "account" || state === "accounts" ? (
        <BrandsFixture alone={state === "account"} />
    ) : (
        <ChangesFixture />
    );
}

export function OriFixture({ state }: { state: OriFixtureState }) {
    const data = fixtureOf(state, useNow());
    const suggestions =
        data.raw === null || data.quotes === null ? NO_SUGGESTIONS : suggestedVoiceFields(data.raw, data.quotes);
    return <OriFixtureScreen data={{ ...data, suggestions }} />;
}

export function OriFlowFixture() {
    const nowMs = useNow();
    const flow = useOriFlow(nowMs);
    const { raw, quotes } = fixtureOf("review", nowMs);
    const suggestions = raw === null || quotes === null ? NO_SUGGESTIONS : suggestedVoiceFields(raw, quotes);
    return (
        <OriFixtureScreen
            data={{ phase: flow.phase, requestText: flow.requestText, resolved: flow.draft, suggestions }}
            flow={flow}
        />
    );
}

const THIS_MONTH = { kind: "calendar", offset: 0, unit: "month" } as const;
const ASKED: Record<VoiceQuestion["subject"], string> = {
    balance: "¿Cuánto tengo?",
    budget: "¿Cuánto me queda del presupuesto?",
    income: "¿Cuánto recibí este mes?",
    net: "¿Cuánto me quedó este mes?",
    spent: "¿Cuánto gasté este mes?",
    upcoming: "¿Qué pagos vienen este mes?",
};
const isSubject = (value: string | undefined): value is VoiceQuestion["subject"] =>
    value !== undefined && value in ASKED;

/** Answers from the ledger on the device; only the reading of the question is made up. */
export function OriAnswerFixture({ matching, state: subject }: { matching?: string; state?: string }) {
    const nowMs = useNow();
    const router = useRouter();
    const asked = isSubject(subject) ? subject : "spent";
    const question: VoiceQuestion = {
        accountName: null,
        categoryName: null,
        matching: matching ?? null,
        period: THIS_MONTH,
        subject: asked,
    };
    return (
        <OriFixtureScreen
            answer={<OriAnswer nowMs={nowMs} onOpen={(href) => router.push(href)} question={question} />}
            data={{
                phase: { kind: "answered", order: 0, question, text: ASKED[asked] },
                requestText: ASKED[asked],
                resolved: null,
                suggestions: NO_SUGGESTIONS,
            }}
        />
    );
}
