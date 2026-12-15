// At buildImportPlan's return, categories and their entries and budgets follow the user's choices.
// A skipped parent leaves a child at the top level. Names compete only on the same side.
// These histories stop at the plan, before any ledger writes.
import { deviceOffset } from "@outlayr/money/ledger-zone";
import { differs, oracleProperty, pass, violation } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { describe } from "vite-plus/test";

import { analyzeSnapshot } from "./analysis";
import { defaultChoices } from "./defaults";
import { buildImportPlan } from "./plan";
import type {
    CategoryTarget,
    ImportChoices,
    ImportPlan,
    ImportSnapshot,
    OutlayrLedgerState,
    PlannedCategory,
    SourceEntry,
} from "./types";

type LedgerCategory = OutlayrLedgerState["categories"][number];
interface Source {
    uid: string;
    title: string;
    income: boolean;
    target: CategoryTarget;
    limit: number | null;
    bring: boolean;
}
interface History {
    label: string;
    sources: Source[];
    ledger: LedgerCategory[];
    budgetIds: string[];
    uncategorized: ImportChoices["uncategorized"];
    missing: boolean[];
}

const sides = [false, true];
const create = { kind: "new" } as const;
const skip = { kind: "skip" } as const;
const existing = { categoryId: "e", kind: "existing" } as const;
const child = { kind: "sub", parent: { mmUid: "p" } } as const;
const underExisting = { kind: "sub", parent: { categoryId: "e" } } as const;

function preset(income: boolean): Extract<CategoryTarget, { kind: "preset" }> {
    return { kind: "preset", presetName: income ? "Paycheck" : "Groceries" };
}

function underPreset(income: boolean): CategoryTarget {
    return { kind: "sub", parent: { presetName: preset(income).presetName } };
}

function row(income: boolean, name: string, overrides: Partial<LedgerCategory> = {}): LedgerCategory {
    return {
        color: "#B56858",
        customName: false,
        icon: "Bank",
        id: "e",
        income,
        name,
        parentId: null,
        preset: null,
        ...overrides,
    };
}

function source(
    uid: string,
    income: boolean,
    title: string,
    target: CategoryTarget,
    limit: number | null = null,
    bring = true
): Source {
    return { bring, income, limit, target, title, uid };
}

function history(label: string, sources: Source[], overrides: Partial<History> = {}): History {
    return { budgetIds: [], label, ledger: [], missing: [], sources, uncategorized: "leave", ...overrides };
}

function entry(note: string, income: boolean, categoryUid: string | null): SourceEntry {
    return {
        accountAmount: null,
        accountUid: "a",
        amount: 10,
        categoryUid,
        createdAt: Date.UTC(2024, 0, 5, 12),
        currency: "USD",
        day: "2024-01-05",
        defaultAmount: 10,
        income,
        note,
        uid: note,
    };
}

interface Written {
    categories: ImportPlan["categories"];
    budgets: ImportPlan["budgets"];
    entries: Pick<ImportPlan["entries"][number], "categoryKey" | "note" | "unreviewed">[];
}

function drive(h: History, observe: (checkpoint: string, value: unknown) => void): void {
    const snapshot: ImportSnapshot = {
        accounts: [
            {
                currency: "USD",
                hidden: false,
                mmColor: null,
                mmIcon: null,
                position: 0,
                removed: false,
                storedBalance: null,
                title: "Cash",
                uid: "a",
            },
        ],
        categories: h.sources.map(({ uid, income, title, limit, target }, position) => ({
            income,
            limit,
            mmColor: position % 2 === 0 ? "#339475" : "#B56858",
            mmIcon: position % 2 === 0 ? "food" : "car",
            parentUid: target.kind === "sub" && "mmUid" in target.parent ? target.parent.mmUid : null,
            position,
            removed: false,
            title,
            uid,
        })),
        defaultCurrency: "USD",
        entries: [
            ...h.sources.map(({ uid, income }) => entry(uid, income, uid)),
            ...h.missing.map((income, index) => entry(`missing${index}`, income, null)),
        ],
        reminderCount: 0,
        removedEntryCount: 0,
        transfers: [],
        unreadRowCount: 0,
        version: 1,
    };
    const ledger: OutlayrLedgerState = {
        accounts: [],
        budgetCategoryIds: h.budgetIds,
        categories: h.ledger,
        currency: "USD",
        currencyChosen: true,
        entries: [],
        offsetAt: deviceOffset,
        presetLabel: (name) => name,
    };
    try {
        const analysis = analyzeSnapshot(snapshot, ledger);
        const choices: ImportChoices = {
            ...defaultChoices(snapshot, analysis, ledger),
            budgets: Object.fromEntries(h.sources.map((s) => [s.uid, s.bring])),
            categories: Object.fromEntries(h.sources.map((s) => [s.uid, s.target])),
            uncategorized: h.uncategorized,
        };
        // Analysis owns icon and palette conversion. These are inputs to the planner.
        observe(
            "styles",
            Object.fromEntries(analysis.categories.map(({ uid, color, icon }) => [uid, { color, icon }]))
        );
        const { categories, budgets, entries } = buildImportPlan(snapshot, analysis, choices, ledger);
        observe("written", {
            categories,
            budgets,
            entries: entries.map(({ note, categoryKey, unreviewed }) => ({ note, categoryKey, unreviewed })),
        } satisfies Written);
    } catch (error) {
        observe("error", String(error));
    }
}

function written(trace: readonly Observation[], field: "categories" | "budgets" = "categories") {
    const plan = trace.find((item) => item.checkpoint === "written")?.value as Written | undefined;
    return Array.isArray(plan?.[field]) ? plan : undefined;
}

function corrupt(change: (plan: Written) => Written) {
    return (trace: readonly Observation[]) =>
        trace.map((item) => (item.checkpoint === "written" ? { ...item, value: change(item.value as Written) } : item));
}

function sorted(rows: readonly unknown[]) {
    return rows.map((item) => JSON.stringify(item)).sort();
}

function nameOf(raw: string) {
    return raw
        .trim()
        .toLowerCase()
        .replaceAll(/\s+/gu, " ")
        .replaceAll(/(^| )\S/gu, (initial) => initial.toUpperCase());
}

function keyOf({ uid, income, target }: Source) {
    switch (target.kind) {
        case "existing": {
            return `existing:${target.categoryId}`;
        }
        case "preset": {
            return `preset:${income ? "in" : "out"}:${target.presetName}`;
        }
        case "skip": {
            return null;
        }
        default: {
            target satisfies Extract<CategoryTarget, { kind: "new" | "sub" }>;
            return `mm:${uid}`;
        }
    }
}

function parentOfSource(h: History, { target, income }: Source): PlannedCategory["parent"] {
    if (target.kind !== "sub") {
        return null;
    }
    const { parent } = target;
    if ("categoryId" in parent) {
        return parent;
    }
    if ("presetName" in parent) {
        return { key: `preset:${income ? "in" : "out"}:${parent.presetName}` };
    }
    const owner = h.sources.find((s) => s.uid === parent.mmUid);
    if (!owner) {
        throw new Error("missing source parent");
    }
    if (owner.target.kind === "existing") {
        return { categoryId: owner.target.categoryId };
    }
    const key = keyOf({ ...owner, income });
    return key == null ? null : { key };
}

function destinations(h: History) {
    const groups = new Map<string, Source[]>();
    for (const s of h.sources) {
        const key = keyOf(s);
        if (key != null) {
            groups.set(key, [...(groups.get(key) ?? []), s]);
        }
        const parent = parentOfSource(h, s);
        if (parent && "key" in parent && parent.key.startsWith("preset:") && !groups.has(parent.key)) {
            groups.set(parent.key, []);
        }
    }
    return groups;
}

function destinationRows(h: History, trace: readonly Observation[]) {
    const styles = trace.find((item) => item.checkpoint === "styles")?.value as
        | Record<string, { color: string; icon: string }>
        | undefined;
    return [...destinations(h)].map(([key, [s]]) => {
        const ledger = h.ledger.find((item) => key === `existing:${item.id}`);
        const isNew = s?.target.kind === "new" || s?.target.kind === "sub";
        return {
            color: isNew ? styles?.[s.uid]?.color : ledger?.color,
            existingId: ledger?.id ?? null,
            icon: isNew ? styles?.[s.uid]?.icon : ledger?.icon,
            income: s?.income ?? key.startsWith("preset:in:"),
            key,
            name: isNew ? s.title.trim() : undefined,
            parent: s ? parentOfSource(h, s) : null,
            preset: key.startsWith("preset:") ? key.split(":")[2] : undefined,
        };
    });
}

function landing(h: History, trace: readonly Observation[]) {
    return {
        categories: sorted(destinationRows(h, trace)),
        entries: sorted(h.sources.map((s) => ({ note: s.uid, categoryKey: keyOf(s) }))),
    };
}

function nameClaims(h: History) {
    const claims = [];
    const groups = destinations(h);
    for (const [key, sources] of groups) {
        const [s] = sources;
        const ledger = h.ledger.find((item) => key === `existing:${item.id}`);
        if (!key.startsWith("preset:") && !ledger) {
            continue;
        }
        const income = s?.income ?? key.startsWith("preset:in:");
        const initial = ledger?.name ?? key.slice(key.lastIndexOf(":") + 1);
        const candidate = s ? nameOf(s.title) : "";
        const untouched =
            !ledger || (ledger.preset != null && !ledger.customName && nameOf(initial) === nameOf(ledger.preset));
        const blocked =
            h.ledger.some((item) => item.income === income && item !== ledger && nameOf(item.name) === candidate) ||
            [...groups.keys()].some(
                (other) =>
                    other !== key &&
                    other.startsWith(`preset:${income ? "in" : "out"}:`) &&
                    nameOf(other.slice(other.lastIndexOf(":") + 1)) === candidate
            ) ||
            h.sources.some(
                (other) =>
                    other !== s &&
                    other.income === income &&
                    other.target.kind !== "skip" &&
                    nameOf(other.title) === candidate
            );
        const keep = sources.length === 1 && candidate !== "" && untouched && !blocked && candidate !== nameOf(initial);
        claims.push({ income, key, name: keep ? candidate : initial, rename: keep && ledger != null });
    }
    return claims;
}

function families(income: boolean) {
    const ledger = [row(income, "Home")];
    return [create, skip, preset(income), existing].flatMap((target) => {
        const p = source("p", income, "Meals", target);
        const c = source("c", income, " Lunch ", child);
        return [
            [p, c],
            [c, p],
        ].map((sources, index) => history(`${income} parent ${target.kind} order ${index}`, sources, { ledger }));
    });
}

const landings = sides.flatMap((income) => [
    ...families(income),
    history(
        `${income} direct parents`,
        [source("x", income, "Lake", underExisting), source("y", income, " Hill ", underPreset(income))],
        { ledger: [row(income, "Travel")] }
    ),
    history(
        `${income} shared targets`,
        [
            source("a", income, "A", preset(income)),
            source("b", income, "B", preset(income)),
            source("c", income, "C", existing),
            source("d", income, "D", existing),
        ],
        { ledger: [row(income, "Home")] }
    ),
]);

const names = sides.flatMap((income) => {
    const target = preset(income);
    const s = source("p", income, " Lunch ", create);
    return [
        history(`${income} same name across sides`, [s, source("q", !income, "lunch", create)]),
        history(`${income} three sources`, [
            s,
            source("q", income, "LUNCH", create),
            source("r", income, "Lunch", create),
        ]),
        history(`${income} ledger suffix`, [s], {
            ledger: [row(income, "lunch"), row(income, "Lunch  2", { id: "f" })],
        }),
        history(`${income} preset wins`, [
            source("a", income, "A", target),
            source("b", income, "B", target),
            source("c", income, target.presetName, create),
        ]),
        history(`${income} existing wins`, [source("a", income, "A", existing), s], { ledger: [row(income, "LUNCH")] }),
        history(`${income} existing parent`, [source("c", income, "Lunch", underExisting)], {
            ledger: [row(income, "Meals"), row(income, "Lunch", { id: "f" })],
        }),
        history(`${income} preset parent`, [source("c", income, "Lunch", underPreset(income))], {
            ledger: [row(income, "Lunch")],
        }),
        history(`${income} renamed parent`, [source("c", income, "Lunch", child), s], {
            ledger: [row(income, "Lunch")],
        }),
    ];
});

function nameOptions(h: History) {
    const fixed = nameClaims(h);
    const reserved = [...h.ledger, ...fixed.filter((claim) => claim.key.startsWith("preset:"))];
    const fresh = h.sources.filter((s) => s.target.kind === "new" || s.target.kind === "sub");
    return { fixed, fresh, reserved };
}

function availableName(h: History, s: Source, others: readonly { income: boolean; name: string; key?: string }[]) {
    const occupied = new Set(others.filter((c) => c.income === s.income).map((c) => nameOf(c.name)));
    const title = s.title.trim();
    const parent = parentOfSource(h, s);
    let label: string | undefined;
    if (parent) {
        label =
            "key" in parent
                ? others.find((c) => c.key === parent.key)?.name
                : h.ledger.find((c) => c.id === parent.categoryId)?.name;
    }
    const base = label ? `${title} (${label})` : title;
    const candidates = [title, base, ...Array.from({ length: occupied.size + 1 }, (_, i) => `${base} ${i + 2}`)];
    const first = candidates.find((name) => !occupied.has(nameOf(name)));
    if (first == null) {
        throw new Error("no available category name");
    }
    return first;
}

const claims = sides.flatMap((income) => {
    const t = preset(income);
    const a = source("a", income, "  small  bITES ", t);
    const existingSource = { ...a, target: existing };
    const untouched = row(income, t.presetName, { preset: t.presetName });
    const gift = { kind: "preset", presetName: "Gifts" } as const;
    return [
        history(`${income} sole source`, [a]),
        history(`${income} shared preset`, [a, source("b", income, "Bills", t)]),
        history(`${income} untouched`, [existingSource], { ledger: [untouched] }),
        history(`${income} shared untouched`, [existingSource, source("b", income, "Bills", existing)], {
            ledger: [untouched],
        }),
        history(`${income} custom`, [existingSource], { ledger: [{ ...untouched, customName: true }] }),
        history(`${income} renamed`, [existingSource], { ledger: [{ ...untouched, name: "Mine" }] }),
        history(`${income} ordinary`, [existingSource], { ledger: [row(income, "Mine")] }),
        history(`${income} unchanged`, [{ ...existingSource, title: t.presetName }], { ledger: [untouched] }),
        history(`${income} ledger conflict`, [a], { ledger: [row(income, "Small Bites")] }),
        history(`${income} opposite ledger`, [a], { ledger: [row(!income, "Small Bites")] }),
        history(`${income} source conflict`, [a, source("b", income, "Small Bites", create)]),
        history(`${income} skipped source`, [a, source("b", income, "Small Bites", skip)]),
        history(`${income} opposite source`, [a, source("b", !income, "Small Bites", create)]),
        history(`${income} new source parent`, [
            { ...a, title: "Gifts" },
            source("c", income, "Birthdays", child),
            source("p", income, "Presents", create),
        ]),
        history(`${income} cross-side Gifts parent`, [
            { ...a, title: "Gifts" },
            source("c", income, "Birthdays", child),
            source("p", !income, "Presents", gift),
        ]),
        ...sides.flatMap((other) => [
            history(`${income} Gifts preset on ${other}`, [
                { ...a, title: "Gifts" },
                source("b", other, "Presents", gift),
            ]),
            history(`${income} Gifts parent on ${other}`, [
                { ...a, title: "Gifts" },
                source("b", other, "Presents", { kind: "sub", parent: { presetName: "Gifts" } }),
            ]),
        ]),
    ];
});

const uncategorized = (["leave", "review", "other"] as const).flatMap((choice) =>
    [[], [false], [true], [true, false, true]].flatMap((missing) =>
        (["absent", "planned", "existing"] as const).flatMap((location) => {
            if (choice !== "other" && missing.length === 0 && location === "absent") {
                return [];
            }
            const sources = [source("a", false, "Lunch", create), source("b", true, "Wages", create)];
            const ledger: LedgerCategory[] = [];
            for (const income of sides) {
                const name = income ? "OTHER income" : "other";
                if (location === "planned") {
                    sources.push(source(`o${income}`, income, name, create));
                }
                if (location === "existing") {
                    ledger.push(row(income, name, { id: `e${income}` }));
                }
            }
            return history(`${choice} ${location} ${missing.join(",") || "none"}`, sources, {
                ledger,
                missing,
                uncategorized: choice,
            });
        })
    )
);
uncategorized.push(
    history("two expenses share a new fallback", [], {
        missing: [false, false],
        uncategorized: "other",
    })
);
for (const income of sides) {
    const name = income ? "Other income" : "Other";
    const accented = income ? "OTHER íncome" : "óther";
    uncategorized.push(
        history(`skipped ${income}`, [source("s", income, "Gone", skip)], { uncategorized: "other" }),
        history(`planned beats ledger ${income}`, [source("s", income, accented, create)], {
            ledger: [row(income, name)],
            missing: [income, income],
            uncategorized: "other",
        }),
        history(`disambiguated source ${income}`, [source("s", income, name.toUpperCase(), create)], {
            ledger: [row(income, name)],
            missing: [income],
            uncategorized: "other",
        }),
        history(`accented ledger ${income}`, [], {
            ledger: [row(income, accented, { color: "#339475", icon: "Car" })],
            missing: [income, income],
            uncategorized: "other",
        }),
        history(`opposite planned fallback ${income}`, [source("s", !income, name, create)], {
            missing: [income],
            uncategorized: "other",
        }),
        history(`opposite ledger fallback ${income}`, [], {
            ledger: [row(!income, name)],
            missing: [income],
            uncategorized: "other",
        })
    );
}

function matchesFallback(income: boolean, name: string) {
    return name.normalize("NFD").replaceAll(/\p{M}/gu, "").toLowerCase() === (income ? "other income" : "other");
}

function fallbackNames(h: History) {
    const { fixed, fresh } = nameOptions(h);
    const labels = fixed.map(({ income, key, name }) => ({ income, key, name }));
    for (const s of fresh) {
        const name = availableName(h, s, [...h.ledger, ...labels]);
        labels.push({ income: s.income, key: `mm:${s.uid}`, name });
    }
    return labels;
}

function entryAssignments(h: History, trace: readonly Observation[]) {
    const labels = fallbackNames(h);
    const planned = destinationRows(h, trace).map((category) => ({
        ...category,
        name: labels.find((c) => c.key === category.key)?.name,
    }));
    const inputs = [
        ...h.sources.map((s) => ({ income: s.income, key: keyOf(s), note: s.uid })),
        ...h.missing.map((income, i) => ({ income, key: null, note: `missing${i}` })),
    ];
    const added = [];
    const unassigned = inputs.filter((e) => e.key == null && h.uncategorized === "other");
    for (const income of new Set(unassigned.map((e) => e.income))) {
        const match = (item: { income: boolean; name: string | undefined }) =>
            item.income === income && item.name != null && matchesFallback(income, item.name);
        const destination = planned.find(match);
        const found = h.ledger.find(match);
        const key = destination?.key ?? (found ? `existing:${found.id}` : `other:${income ? "in" : "out"}`);
        if (!destination) {
            const color = income ? "#1190A5" : "#B56858";
            added.push({
                color: found ? found.color : color,
                existingId: found?.id ?? null,
                icon: found ? found.icon : "MoreHorizontalCircle01",
                income,
                key,
                name: found?.name ?? (income ? "Other income" : "Other"),
                parent: null,
            });
        }
        for (const input of unassigned) {
            if (input.income === income) {
                input.key = key;
            }
        }
    }
    const entries = inputs.map(({ note, key }) => [note, key, key == null && h.uncategorized === "review"]);
    return { categories: sorted([...planned, ...added]), entries: sorted(entries) };
}

const limits = [existing, preset(false), create, skip].flatMap((target) =>
    sides.flatMap((budgeted) =>
        sides.map((bring) =>
            history(
                `${target.kind} budgeted ${budgeted} bring ${bring}`,
                [
                    source("p", false, "Meals", target, 12.25, bring),
                    source("b", false, "Snacks", target, 7.5),
                    source("c", false, "Lunch", child, 3.75),
                    source("d", false, "Coffee", create, null),
                ],
                { budgetIds: budgeted ? ["e"] : [], ledger: [row(false, "Food")] }
            )
        )
    )
);

function expectedBudgets(h: History) {
    return sorted(
        [...destinations(h)].flatMap(([key, sources]) => {
            if (h.budgetIds.some((id) => key === `existing:${id}`)) {
                return [];
            }
            const amounts = sources.flatMap((s) => (s.bring && s.limit != null ? [s.limit] : []));
            return amounts.length ? [[key, amounts.reduce((sum, amount) => sum + amount, 0)]] : [];
        })
    );
}

const driver = { driver: drive, label: (h: History) => h.label };
const decision = "Decision by Daniel Esteves (GitHub danestves), 2026-12-15: ";

function missingPlan(trace: readonly Observation[], law: string) {
    const last = trace.at(-1);
    const detail = last?.checkpoint === "error" ? String(last.value) : "Missing result list in the import plan";
    return violation("written", detail, law);
}

function claimedNames(plan: Written) {
    return sorted(
        plan.categories
            .filter((c) => c.existingId != null || c.key.startsWith("preset:"))
            .map(({ income, key, name, renamesExisting }) => ({ income, key, name, rename: renamesExisting ?? false }))
    );
}

describe("import category plan", () => {
    oracleProperty({
        ...driver,
        id: "import-category-landing",
        law: {
            statement:
                "For every category, new and sub create its trimmed title, color and icon, existing and preset share their target, skip creates nothing, and entries use the resulting key.",
            authority: `${
                decision
            }A sub category follows its parent's target. A sub category whose parent is skipped becomes a top-level category and its entries keep it.`,
            limits: "One entry per source, no name collisions, one level of nesting and English preset labels. Analysis supplies the styles.",
        },
        owns: [
            "src/plan.ts#planCategories",
            "src/plan.ts#planPlainEntries",
            "src/plan.ts#categoryChoiceKey",
            "src/plan.ts#parentOf",
            "src/plan.ts#ensureExisting",
            "src/plan.ts#ensurePreset",
            "src/plan.ts#presetFor",
            "src/plan.ts#presetKey",
        ],
        histories: {
            enumerated: landings,
            states: ["new", "skip", "existing", "preset", "direct existing", "direct preset", "shared"],
        },
        reached: (h) => {
            const states = new Set<string>();
            for (const { target } of h.sources) {
                if (target.kind !== "sub") {
                    continue;
                }
                const { parent } = target;
                if ("mmUid" in parent) {
                    const owner = h.sources.find((s) => s.uid === parent.mmUid);
                    if (owner) {
                        states.add(owner.target.kind);
                    }
                } else {
                    states.add("presetName" in parent ? "direct preset" : "direct existing");
                }
            }
            if ([...destinations(h).values()].some((group) => group.length > 1)) {
                states.add("shared");
            }
            return states;
        },
        model: landing,
        check: (_, trace, expected: ReturnType<typeof landing>) => {
            const plan = written(trace);
            if (!plan) {
                return missingPlan(trace, "landing");
            }
            const categories = plan.categories.map(
                ({ color, existingId, icon, income, key, name, parent, preset: identity }) => ({
                    color: key.startsWith("preset:") ? undefined : color,
                    existingId,
                    icon: key.startsWith("preset:") ? undefined : icon,
                    income,
                    key,
                    name: key.startsWith("mm:") ? name : undefined,
                    parent,
                    preset: identity,
                })
            );
            const entries = plan.entries.map(({ note, categoryKey }) => ({ note, categoryKey }));
            return (
                differs("written", "landing", { categories: sorted(categories), entries: sorted(entries) }, expected) ??
                pass
            );
        },
        calibrations: [
            {
                name: "skipping the parent loses its child's entry category",
                law: "landing",
                history: { enumerated: "false parent skip order 0" },
                corrupt: corrupt((plan) => ({
                    ...plan,
                    entries: plan.entries.map((e) => ({ ...e, categoryKey: null })),
                })),
            },
        ],
    });

    oracleProperty({
        ...driver,
        id: "import-category-unique-names",
        law: {
            statement:
                "For every side, ledger and planned names are unique after case and whitespace normalization, with existing and preset names reserved before new ones.",
            authority: `${
                decision
            }A taken new name tries the parent's display name in parentheses when present, then successive suffixes from 2 until free.`,
            limits: "One-level families with up to three competing new names. Either peer may win the unsuffixed name.",
        },
        owns: ["src/plan.ts#uniquePlannedNames", "src/plan.ts#parentDepth", "src/plan.ts#parentDisplayName"],
        histories: { enumerated: names, states: ["across sides", "ledger", "numbered", "parent", "preset"] },
        reached: (h) => [
            ...(h.sources.some((s) => s.income !== h.sources[0]?.income) ? ["across sides"] : []),
            ...(h.ledger.length ? ["ledger"] : []),
            ...(h.sources.filter((s) => s.target.kind === "new").length >= 3 ? ["numbered"] : []),
            ...(h.sources.some((s) => s.target.kind === "sub") ? ["parent"] : []),
            ...(h.sources.some((s) => s.target.kind === "preset") ? ["preset"] : []),
        ],
        model: nameOptions,
        check: (h, trace, expected: ReturnType<typeof nameOptions>) => {
            const plan = written(trace);
            if (!plan) {
                return missingPlan(trace, "unique names");
            }
            const fixed = differs("reserved", "unique names", claimedNames(plan), sorted(expected.fixed));
            if (fixed) {
                return fixed;
            }
            const fresh = plan.categories.filter((c) => c.key.startsWith("mm:"));
            const keys = differs(
                "created",
                "unique names",
                sorted(fresh.map((c) => c.key)),
                sorted(expected.fresh.map(keyOf))
            );
            if (keys) {
                return keys;
            }
            for (const s of expected.fresh) {
                const category = fresh.find((c) => c.key === keyOf(s));
                // All earlier choices must be occupied, whoever won each name.
                const first = availableName(h, s, [...expected.reserved, ...fresh.filter((c) => c !== category)]);
                const mismatch = differs(s.uid, "unique names", [category?.income, category?.name], [s.income, first]);
                if (mismatch) {
                    return mismatch;
                }
            }
            return pass;
        },
        calibrations: [
            {
                name: "two new categories share the unsuffixed name",
                law: "unique names",
                history: { enumerated: "false three sources" },
                corrupt: corrupt((plan) => ({
                    ...plan,
                    categories: plan.categories.map((c) => ({ ...c, name: "Lunch" })),
                })),
            },
        ],
    });

    oracleProperty({
        ...driver,
        id: "import-category-kept-name",
        law: {
            statement:
                "For every new or untouched existing preset with exactly one source, keep its normalized title unless another ledger category, planned preset or non-skipped source takes it on that side.",
            authority: `${
                decision
            }A single source names its preset only when its name is free on the same side. User-renamed categories and shared targets keep their names.`,
            limits: "English preset labels, nonempty source titles, at most three sources. A renamed existing preset must carry the rename flag.",
        },
        owns: [
            "src/plan.ts#keptCategoryNames",
            "src/plan.ts#plannedLabels",
            "src/plan.ts#untouchedPreset",
            "src/plan.ts#matchedKey",
        ],
        histories: {
            enumerated: claims,
            states: [
                "single",
                "multiple",
                "untouched",
                "custom",
                "ledger",
                "source",
                "skipped",
                "same-side preset",
                "opposite-side preset",
                "preset parent",
                "cross-side preset parent",
                "new source parent",
            ],
        },
        reached: (h) => {
            const [s, other] = h.sources;
            const [item] = h.ledger;
            const states = [...destinations(h).values()].some((group) => group.length > 1) ? ["multiple"] : ["single"];
            if (item && s?.target.kind === "existing") {
                states.push(item.customName || item.name !== item.preset ? "custom" : "untouched");
            }
            if (item && item.income === s?.income && nameOf(item.name) === nameOf(s.title)) {
                states.push("ledger");
            }
            if (other && s && other.income === s.income && nameOf(other.title) === nameOf(s.title)) {
                states.push(other.target.kind === "skip" ? "skipped" : "source");
            }
            if (other && s && keyOf(s) !== keyOf(other)) {
                const parent = other.target.kind === "sub" ? other.target.parent : null;
                const owner =
                    parent && "mmUid" in parent ? h.sources.find((candidate) => candidate.uid === parent.mmUid) : null;
                const presetParent = parent && ("presetName" in parent || owner?.target.kind === "preset");
                if (other.target.kind === "preset" || presetParent) {
                    states.push(other.income === s.income ? "same-side preset" : "opposite-side preset");
                }
                if (presetParent) {
                    states.push("preset parent");
                }
                if (owner?.target.kind === "preset" && owner.income !== other.income) {
                    states.push("cross-side preset parent");
                }
                if (owner?.target.kind === "new") {
                    states.push("new source parent");
                }
            }
            return states;
        },
        model: nameClaims,
        check: (_, trace, expected: ReturnType<typeof nameClaims>) => {
            const plan = written(trace);
            return plan
                ? (differs("written", "kept name", claimedNames(plan), sorted(expected)) ?? pass)
                : missingPlan(trace, "kept name");
        },
        calibrations: [
            {
                name: "the preset always keeps its default label",
                law: "kept name",
                history: { enumerated: "false sole source" },
                corrupt: corrupt((plan) => ({
                    ...plan,
                    categories: plan.categories.map((c) => ({ ...c, name: c.preset ?? c.name })),
                })),
            },
        ],
    });

    oracleProperty({
        ...driver,
        id: "import-category-parents-first",
        law: {
            statement:
                "For every planned parent and child, the parent's index in plan.categories precedes the child's.",
            authority: `${decision}Parents come before their children in the plan.`,
            limits: "Existing parent ids already exist in the ledger. No order is imposed on independent categories.",
        },
        owns: ["src/plan.ts#buildImportPlan"],
        histories: { enumerated: landings, states: ["parent first", "child first", "preset parent"] },
        model: (h: History) =>
            h.sources.flatMap((s) => {
                const parent = parentOfSource(h, s);
                return parent && "key" in parent ? [{ child: keyOf(s), parent: parent.key }] : [];
            }),
        reached: (h, _, edges) =>
            edges.map(({ child: uid, parent }) => {
                if (parent.startsWith("preset:")) {
                    return "preset parent";
                }
                const keys = h.sources.map(keyOf);
                return keys.indexOf(uid) < keys.indexOf(parent) ? "child first" : "parent first";
            }),
        check: (_, trace, edges) => {
            const plan = written(trace);
            if (!plan) {
                return missingPlan(trace, "parents first");
            }
            const keys = plan.categories.map((c) => c.key);
            for (const edge of edges) {
                if (
                    !edge.child ||
                    !keys.includes(edge.parent) ||
                    keys.indexOf(edge.parent) >= keys.indexOf(edge.child)
                ) {
                    return violation("written", `${edge.parent} must precede ${edge.child}`, "parents first");
                }
            }
            return pass;
        },
        calibrations: [
            {
                name: "a child is written before its new parent",
                law: "parents first",
                history: { enumerated: "false parent new order 1" },
                corrupt: corrupt((plan) => ({ ...plan, categories: plan.categories.toReversed() })),
            },
        ],
    });

    oracleProperty({
        ...driver,
        id: "import-category-uncategorized",
        law: {
            statement:
                "For every entry left without a category, leave keeps it reviewed and uncategorized, and review marks exactly unassigned entries unreviewed. Neither adds rows. Only other assigns one fallback per side with unassigned entries, matching Other for expenses or Other income for income regardless of case or accents. Entries join a planned match first. Otherwise the plan links a ledger match with its id, name, color, icon, side and null parent, or creates a row with null existingId and parent, MoreHorizontalCircle01 and expense #B56858 or income #1190A5.",
            authority: `${
                decision
            }Only other fills missing categories, preferring a planned match, then the existing category with its own details, then a new top-level fallback with the side's default style.`,
            limits: "Ordinary entries with missing, skipped or new categories. English fallback names and ledger categories with a color and icon.",
        },
        owns: ["src/plan.ts#buildImportPlan"],
        histories: {
            enumerated: uncategorized,
            states: [
                "leave",
                "review",
                "other",
                "planned",
                "planned over existing",
                "existing",
                "create",
                "expense",
                "income",
                "none",
                "skipped",
            ],
        },
        reached: (h) => {
            const states: string[] = [h.uncategorized];
            const skipped = h.sources.filter((s) => s.target.kind === "skip");
            if (skipped.length) {
                states.push("skipped");
            }
            const labels = fallbackNames(h);
            const missing = new Set([...h.missing, ...skipped.map((s) => s.income)]);
            if (missing.size === 0) {
                states.push("none");
            }
            for (const income of missing) {
                states.push(income ? "income" : "expense");
                if (h.uncategorized === "other") {
                    const planned = labels.some((c) => c.income === income && matchesFallback(income, c.name));
                    const linked = h.ledger.some((c) => c.income === income && matchesFallback(income, c.name));
                    if (planned) {
                        states.push("planned");
                        if (linked) {
                            states.push("planned over existing");
                        }
                    } else {
                        states.push(linked ? "existing" : "create");
                    }
                }
            }
            return new Set(states);
        },
        model: entryAssignments,
        check: (_, trace, expected: ReturnType<typeof entryAssignments>) => {
            const plan = written(trace);
            if (!plan) {
                return missingPlan(trace, "uncategorized");
            }
            const categories = sorted(
                plan.categories.map(({ color, existingId, icon, income, key, name, parent }) => ({
                    color,
                    existingId,
                    icon,
                    income,
                    key,
                    name,
                    parent,
                }))
            );
            const entries = sorted(
                plan.entries.map(({ note, categoryKey, unreviewed }) => [note, categoryKey, unreviewed])
            );
            return differs("written", "uncategorized", { categories, entries }, expected) ?? pass;
        },
        calibrations: [
            {
                name: "a ledger fallback would be created again",
                law: "uncategorized",
                history: { enumerated: "accented ledger true" },
                corrupt: corrupt((plan) => ({
                    ...plan,
                    categories: plan.categories.map((c) => ({ ...c, existingId: null })),
                })),
            },
            {
                name: "review flags categorized entries too",
                law: "uncategorized",
                history: { enumerated: "review absent false" },
                corrupt: corrupt((plan) => ({
                    ...plan,
                    entries: plan.entries.map((e) => ({ ...e, unreviewed: true })),
                })),
            },
        ],
    });

    oracleProperty({
        ...driver,
        id: "import-category-budgets",
        work: { ratio: 1 },
        law: {
            statement:
                "For every destination without an existing budget, the plan has one budget summing all selected limits that land there, and none without selected limits.",
            authority: `${
                decision
            }Combine brought limits by category, omitting skipped categories and destinations with budgets.`,
            limits: "Expense limits in USD, including absent limits and exact quarter-dollar amounts. No currency conversion.",
        },
        owns: ["src/plan.ts#buildImportPlan"],
        histories: { enumerated: limits, states: ["combined", "protected", "skipped", "declined", "absent", "child"] },
        reached: (h) => {
            const states = [];
            for (const [key, group] of destinations(h)) {
                if (h.budgetIds.some((id) => key === `existing:${id}`)) {
                    states.push("protected");
                } else if (group.filter((s) => s.limit != null && s.bring).length > 1) {
                    states.push("combined");
                }
            }
            if (h.sources.some((s) => s.target.kind === "skip" && s.bring)) {
                states.push("skipped");
            }
            if (h.sources.some((s) => !s.bring)) {
                states.push("declined");
            }
            if (h.sources.some((s) => s.limit == null)) {
                states.push("absent");
            }
            if (h.sources.some((s) => s.target.kind === "sub" && s.bring)) {
                states.push("child");
            }
            return states;
        },
        model: expectedBudgets,
        check: (_, trace, expected: string[]) => {
            const plan = written(trace, "budgets");
            return plan
                ? (differs(
                      "written",
                      "budgets",
                      sorted(plan.budgets.map(({ categoryKey, amount }) => [categoryKey, amount])),
                      expected
                  ) ?? pass)
                : missingPlan(trace, "budgets");
        },
        calibrations: [
            {
                name: "a second limit replaces the first",
                law: "budgets",
                history: { enumerated: "existing budgeted false bring true" },
                corrupt: corrupt((plan) => ({
                    ...plan,
                    budgets: plan.budgets.map((b) => (b.categoryKey === "existing:e" ? { ...b, amount: 7.5 } : b)),
                })),
            },
        ],
    });
});
