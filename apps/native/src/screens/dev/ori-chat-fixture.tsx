import { DEVICE_ZONE } from "@outlayr/money/zoned-calendar";
import { Redirect, useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { useSharedValue } from "react-native-reanimated";

import { OriEntryFields } from "@/components/ori/ori-card";
import type {
    OriChange,
    OriChat,
    OriChatState,
    OriChatViewProps,
    OriDraft,
    OriReply,
    OriTurn,
} from "@/components/ori/ori-chat-props";
import { OriChatView } from "@/components/ori/ori-chat-view";
import type { OriInputHandle } from "@/components/ori/ori-dock";
import { OriNotice } from "@/components/ori/ori-notice";
import type { TodayProps } from "@/components/ori/ori-today";
import { useNow } from "@/data/use-now";
import type { ResolvedVoiceEntry } from "@/domain/voice-entry";
import { useTimers } from "@/lib/lifecycle";

const NOOP = () => undefined;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const USD = "USD";
const VES = "VES";
const TAKENOS = { domain: "takenos.com", name: "Takenos" };
const LOGO = "https://www.google.com/s2/favicons?domain=takenos.com&sz=128";
const CORRECTION = "Se me olvidó decirte que esa cuenta de Taquenos inicia con 120 dólares.";
const FIRST = "Abre una cuenta en Takenos con 120 dólares y anota un gasto de 190 000 bolívares en Farmatodo.";

const change = (over: Partial<OriChange> & { key: string }): OriChange => ({
    before: null,
    checked: true,
    company: null,
    detail: "",
    edit: null,
    fields: null,
    gain: false,
    guess: null,
    money: null,
    name: null,
    problem: null,
    touched: false,
    ...over,
});

const account = (over: Partial<OriChange> = {}) =>
    change({
        company: { brand: TAKENOS, kind: "noPicture", trying: true },
        detail: "Nueva cuenta",
        key: "account",
        money: { amount: 0, currency: USD },
        name: "Takenos",
        ...over,
    });

const CORRECTED: Partial<OriChange> = {
    before: { amount: 0, currency: USD },
    detail: "Saldo inicial",
    gain: true,
    money: { amount: 120, currency: USD },
    touched: true,
};

const purchase = (over: Partial<OriChange> = {}) =>
    change({
        detail: "Gasto · Venezolano de Crédito · Salud · Hoy",
        key: "purchase",
        money: { amount: 190_000, currency: VES },
        name: "Farmatodo",
        ...over,
    });

const draftOf = (settled: boolean, ...changes: OriChange[]): OriDraft => ({
    asks: "save",
    changes,
    saving: false,
    settled,
});

const waiting = (key: string, name: string) => ({ fate: "waiting", key, money: null, name }) as const;

function turnsBefore(now: number): OriTurn[] {
    return [
        {
            at: new Date(now - 5 * MINUTE),
            id: "first",
            photo: null,
            reply: {
                changes: [waiting("account", "Takenos")],
                kind: "changed",
                touched: [{ how: "added", what: "account" }],
            },
            text: "Abre una cuenta en Takenos.",
        },
        {
            at: new Date(now - 2 * MINUTE),
            id: "second",
            photo: null,
            reply: {
                changes: [waiting("purchase", "Farmatodo")],
                kind: "changed",
                touched: [{ how: "added", what: "expense" }],
            },
            text: "Gasté 190 000 bolívares en Farmatodo con Venezolano de Crédito.",
        },
    ];
}

const changed = (fate: "deleted" | "dropped" | "saved" | "undone", name: string, amount: number): OriReply => ({
    changes: [{ fate, key: name, money: { amount, currency: USD }, name }],
    kind: "changed",
    touched: [{ how: "added", what: "expense" }],
});

function past(now: number): OriTurn[] {
    const at = (minutes: number) => new Date(now - DAY - minutes * MINUTE);
    return [
        { at: at(9), id: "p1", photo: null, reply: changed("saved", "Almuerzo", 8), text: "Pagué $8 por el almuerzo." },
        { at: at(8), id: "p2", photo: null, reply: changed("dropped", "Propina", 4), text: "Agrega $4 de propina." },
        { at: at(7), id: "p3", photo: null, reply: changed("undone", "Taxi", 12), text: "Taxi, 12 dólares." },
        { at: at(6), id: "p4", photo: null, reply: changed("deleted", "Café", 3), text: "Café por 3." },
    ];
}

const corrects = (now: number, reply: OriReply): OriTurn => ({
    at: new Date(now),
    id: "third",
    photo: null,
    reply,
    text: CORRECTION,
});

const DONE: OriReply = {
    changes: [waiting("account", "Takenos")],
    kind: "changed",
    touched: [{ how: "changed", what: "balance" }],
};

const work = (stage: Extract<OriReply, { kind: "working" }>["stage"]): OriReply => ({ kind: "working", stage });
const FOUND = { brand: TAKENOS, kind: "found", uri: LOGO } as const;
const SEARCHING = { company: "Takenos", kind: "lookingUp" } as const;

const correction = (now: number, reply: OriReply, draft: OriDraft): OriChat => ({
    draft,
    id: "chat",
    queue: [],
    turns: [...turnsBefore(now), corrects(now, reply)],
});

const alone = (now: number, reply: OriReply, draft: OriDraft | null, text = FIRST): OriChat => ({
    draft,
    id: "chat",
    queue: [],
    turns: [{ at: new Date(now), id: "only", photo: null, reply, text }],
});

/** One reply from the message to the end, as the server reports it. */
const correctionSteps = (now: number): OriChat[] => [
    { ...correction(now, DONE, draftOf(true, account(), purchase())), turns: turnsBefore(now) },
    correction(now, work({ kind: "sending" }), draftOf(false, account(), purchase())),
    correction(now, work({ kind: "received" }), draftOf(false, account(), purchase())),
    correction(now, work({ kind: "readingWords" }), draftOf(false, account(), purchase())),
    correction(now, work({ kind: "preparing" }), draftOf(false, account(), purchase())),
    correction(
        now,
        work({ kind: "preparing" }),
        draftOf(false, account({ ...CORRECTED, money: { amount: null, currency: USD } }), purchase())
    ),
    correction(now, work({ kind: "preparing" }), draftOf(false, account(CORRECTED), purchase())),
    correction(now, DONE, draftOf(true, account({ ...CORRECTED, company: SEARCHING }), purchase())),
    correction(now, DONE, draftOf(true, account({ ...CORRECTED, company: FOUND }), purchase())),
];

const firstSteps = (now: number): OriChat[] => {
    const preparing = work({ kind: "preparing" });
    const partial = account({
        company: { kind: "none" },
        gain: true,
        money: { amount: null, currency: USD },
        touched: true,
    });
    const opened = account({
        company: { kind: "none" },
        gain: true,
        money: { amount: 120, currency: USD },
        touched: true,
    });
    const done: OriReply = {
        changes: [waiting("account", "Takenos"), waiting("purchase", "Farmatodo")],
        kind: "changed",
        touched: [
            { how: "added", what: "account" },
            { how: "added", what: "expense" },
        ],
    };
    return [
        { draft: null, id: "chat", queue: [], turns: [] },
        alone(now, work({ kind: "sending" }), null),
        alone(now, work({ kind: "received" }), null),
        alone(now, work({ kind: "readingWords" }), null),
        alone(now, preparing, null),
        alone(
            now,
            preparing,
            draftOf(false, account({ company: { kind: "none" }, detail: "", money: null, name: null, touched: true }))
        ),
        alone(now, preparing, draftOf(false, partial)),
        alone(now, preparing, draftOf(false, opened)),
        alone(
            now,
            preparing,
            draftOf(false, opened, purchase({ detail: "Gasto", money: { amount: null, currency: VES }, touched: true }))
        ),
        alone(now, preparing, draftOf(false, opened, purchase({ touched: true }))),
        alone(now, done, draftOf(true, { ...opened, company: SEARCHING }, purchase({ touched: true }))),
        alone(now, done, draftOf(true, { ...opened, company: FOUND }, purchase({ touched: true }))),
    ];
};

const LONG = 60;

function longChat(now: number): OriChat {
    const turns = Array.from({ length: LONG }, (_, index): OriTurn => {
        const [turn] = past(now - (LONG - index) * 7 * MINUTE).slice(index % 4);
        // SAFETY: the remainder of a division by four is always one of the four.
        return { ...(turn as OriTurn), id: `long-${index}` };
    });
    return { ...correction(now, DONE, draftOf(true, account(CORRECTED), purchase())), turns };
}

function single(now: number): OriChat {
    const entry: ResolvedVoiceEntry = {
        accountId: "bank",
        accountUnresolved: false,
        amount: 15,
        categoryId: "food",
        categoryUnresolved: false,
        currency: USD,
        date: new Date(now),
        details: null,
        domain: null,
        income: false,
        kind: "entry",
        merchant: "Farmatodo",
        pendingCategory: null,
        recurrence: null,
        spokenAccount: null,
    };
    const fields = (
        <OriEntryFields
            accountName={() => "Banesco"}
            asksAccount
            categoryName={() => "Comida"}
            draft={entry}
            onAccount={NOOP}
            onCategory={NOOP}
            onDate={NOOP}
            onDetails={NOOP}
            onSchedule={NOOP}
            showCategorySuggested={false}
            showDateSuggested
            zone={DEVICE_ZONE}
        />
    );
    const row = purchase({
        checked: null,
        detail: "Gasto",
        edit: { money: NOOP, name: NOOP },
        fields,
        money: { amount: 15, currency: USD },
        touched: true,
    });
    const reply: OriReply = {
        changes: [waiting("purchase", "Farmatodo")],
        kind: "changed",
        touched: [{ how: "added", what: "expense" }],
    };
    return alone(now, reply, draftOf(true, row), "Registra $15 en comida en Farmatodo");
}

function many(now: number): OriChat {
    const unknown = { brand: TAKENOS, kind: "noPicture", trying: false } as const;
    return alone(
        now,
        {
            changes: [waiting("account", "Takenos"), waiting("purchase", "Farmatodo")],
            kind: "changed",
            touched: [
                { how: "added", what: "account" },
                { how: "added", what: "expense" },
            ],
        },
        draftOf(
            true,
            account({ company: unknown }),
            account({ company: { kind: "none" }, guess: "Belo", key: "guess", name: "Velo" }),
            account({ company: FOUND, key: "found", money: { amount: 120, currency: USD } }),
            purchase({ checked: false }),
            purchase({
                key: "problem",
                name: "Ferretería",
                problem: { fixable: true, text: "¿Qué categoría?" },
            })
        )
    );
}

const FAILED: OriReply = { kind: "failed", reason: "timeout" };
const KEPT = (settled = true) => draftOf(settled, account(), purchase());

const STATES = {
    answered: (now) =>
        alone(
            now,
            {
                actions: [{ label: "Ver presupuesto", onPress: NOOP }],
                body: <OriNotice body="Quedan $120.00 para 12 días." title="Vas bien este mes" />,
                kind: "answered",
            },
            null,
            "¿Cómo voy este mes?"
        ),
    asked: (now) =>
        alone(
            now,
            {
                choices: ["Banesco", "Venezolano de Crédito", "Efectivo"].map((label) => ({ label, onPress: NOOP })),
                kind: "asked",
                prompt: "¿Con qué cuenta pagaste?",
            },
            null,
            "Gasté 190 000 bolívares en Farmatodo."
        ),
    failed: (now) => correction(now, FAILED, KEPT()),
    "failed-alone": (now) => alone(now, FAILED, null),
    long: longChat,
    many,
    new: () => ({ draft: null, id: "new", queue: [], turns: [] }),
    past: (now) => ({
        ...correction(now, DONE, draftOf(true, account({ ...CORRECTED, company: FOUND }), purchase())),
        turns: [...past(now), corrects(now, DONE)],
    }),
    photo: (now) => ({
        ...alone(now, work({ kind: "readingPhoto" }), null),
        turns: [
            {
                at: new Date(now),
                id: "photo",
                photo: { height: 128, uri: LOGO, width: 128 },
                reply: work({ kind: "readingPhoto" }),
                text: "",
            },
        ],
    }),
    queue: (now) => ({
        ...correction(now, work({ kind: "preparing" }), draftOf(false, account(CORRECTED), purchase())),
        queue: [
            "Y el gasto fue ayer.",
            "Ponle la etiqueta salud.",
            "Agrega un taxi de 4.",
            "Y un café.",
            "Eso es todo.",
        ].map((text, index) => ({ id: String(index), text })),
    }),
    single,
    stopped: (now) => correction(now, { kind: "stopped" }, KEPT()),
    unkept: (now) =>
        correction(
            now,
            { kind: "unkept", reply: DONE },
            draftOf(true, account({ ...CORRECTED, company: FOUND }), purchase())
        ),
    voice: (now) => alone(now, work({ kind: "hearing" }), null, ""),
} satisfies Record<string, (now: number) => OriChat>;

/** A single expense, whose fields open once nothing can move. */
const oneSteps = (now: number): OriChat[] => {
    const { draft, turns } = single(now);
    const text = turns[0]?.text;
    const arrives = (row: Partial<OriChange>) =>
        alone(
            now,
            work({ kind: "preparing" }),
            draftOf(false, purchase({ checked: null, touched: true, ...row })),
            text
        );
    return [
        { draft: null, id: "chat", queue: [], turns: [] },
        alone(now, work({ kind: "received" }), null, text),
        arrives({ detail: "Gasto", money: null }),
        arrives({ detail: "Gasto · Comida", money: { amount: 15, currency: USD } }),
        arrives({ detail: "Gasto · Comida · Banesco · Hoy", money: { amount: 15, currency: USD } }),
        { draft, id: "chat", queue: [], turns },
    ];
};

const FLOWS = { correction: correctionSteps, first: firstSteps, one: oneSteps };
const STEP_MS = 1400;

const has = <Known extends object>(known: Known, key: string): key is Extract<keyof Known, string> =>
    Object.hasOwn(known, key);

function useFlow(state: string, step: number | null, now: number) {
    const timers = useTimers();
    const steps = has(FLOWS, state) ? FLOWS[state](now) : [];
    const [at, setAt] = useState(step ?? 0);
    const play = (from = 0) => {
        timers.clear();
        setAt(from);
        for (const index of steps.keys()) {
            if (index > from) {
                timers.after((index - from) * STEP_MS, () => setAt(index));
            }
        }
    };
    return { chat: steps[at] ?? null, play };
}

/** Every state of the chat by name, `loading`, `offline` and `gone` too. Send plays `first`, `one` and `correction`. */
export function DevOriChat() {
    const { state = "first", step } = useLocalSearchParams<{ state?: string; step?: string }>();
    return __DEV__ ? (
        <Fixture key={`${state}:${step}`} state={state} step={step === undefined ? null : Number(step)} />
    ) : (
        <Redirect href="/" />
    );
}

function Fixture({ state, step }: { state: string; step: number | null }) {
    const router = useRouter();
    const [now] = useState(useNow());
    const level = useSharedValue(0.4);
    const inputRef = useRef<OriInputHandle | null>(null);
    const [text, setText] = useState("");
    const [removed, setRemoved] = useState<readonly string[]>([]);
    const [dropped, setDropped] = useState<readonly string[]>([]);
    const [voice, setVoice] = useState<OriChatViewProps["input"]["voice"]>("off");
    const flow = useFlow(state, step, now);

    const base = flow.chat ?? (has(STATES, state) ? STATES[state](now) : null);
    const chat = base && {
        ...base,
        draft: base.draft && {
            ...base.draft,
            changes: base.draft.changes.map((row) => (dropped.includes(row.key) ? { ...row, checked: false } : row)),
        },
        queue: base.queue.filter(({ id }) => !removed.includes(id)),
    };
    let shown: OriChatState = { kind: "loading" };
    if (chat !== null) {
        shown = { chat, kind: "open" };
    } else if (state === "offline" || state === "gone") {
        shown = { kind: "unavailable", why: state };
    }

    const today: TodayProps = {
        onChange: NOOP,
        onDismiss: NOOP,
        result: {
            currency: USD,
            fact: null,
            kind: "matters",
            matters: [
                {
                    budget: {
                        amount: 400,
                        carry: 0,
                        currency: USD,
                        id: "food",
                        main: false,
                        name: "Mercado",
                        spent: 348,
                        updatedAt: new Date(now),
                        window: { end: new Date(now + 12 * DAY), start: new Date(now - 18 * DAY) },
                    },
                    dismiss: { key: "food", until: 0 },
                    kind: "budget",
                    raise: 450,
                },
            ],
            now: new Date(now),
        },
    };
    const toggle = (key: string) =>
        setDropped((before) => (before.includes(key) ? before.filter((item) => item !== key) : [...before, key]));

    return (
        <OriChatView
            chat={shown}
            entitled
            examples={["Gasté 15 en el almuerzo", "¿Cuánto gasté este mes?"]}
            input={{ level, partial: "", ref: inputRef, text, voice }}
            on={{
                attach: NOOP,
                cancelVoice: () => setVoice("off"),
                changeText: setText,
                chooseCompany: NOOP,
                close: () => router.back(),
                finishVoice: () => setVoice("off"),
                focusInput: NOOP,
                guess: NOOP,
                manual: NOOP,
                newChat: () => router.setParams({ state: "new", step: undefined }),
                open: NOOP,
                pressChange: toggle,
                reload: NOOP,
                removeQueued: (id) => setRemoved((before) => [...before, id]),
                resume: () => router.setParams({ state: "past", step: undefined }),
                retry: () => flow.play(),
                save: NOOP,
                seePro: NOOP,
                send: () => {
                    setText("");
                    flow.play(1);
                },
                settings: NOOP,
                startVoice: () => setVoice("listening"),
                stop: NOOP,
                tryExample: setText,
            }}
            today={today}
            unsaved={state === "new" ? { count: 2, title: "Takenos y Farmatodo" } : null}
            zone={DEVICE_ZONE}
        />
    );
}
