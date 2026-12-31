import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useOnMount } from "@outlayr/shared/lifecycle";
import { useHotkey } from "@tanstack/react-hotkeys";
import { useNavigate } from "@tanstack/react-router";
import { Fragment, lazy, Suspense, useRef, useState } from "react";
import type { RefObject } from "react";
import { useIntlayer } from "react-intlayer";

import type { FoldedRow } from "@/components/dashboard/home/rows";
import { archiveExport } from "@/components/dashboard/settings/data/archive-export";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { QuickExpenseReview, useQuickExpense } from "@/components/dashboard/transactions/quick-expense";
import { RuleDialog } from "@/components/dashboard/transactions/rule-dialog-lazy";
import { Button } from "@/components/ui/button";
import { Command, CommandDialog, CommandInput } from "@/components/ui/command";
import { Kbd } from "@/components/ui/kbd";
import type { BankInstitution } from "@/lib/linked-banks";
import { syncNow } from "@/lib/sync-now";

import { usePaletteClaim } from "./palette-claim";
import { onTyping, setPaletteOpen, takeTyped, usePaletteOpening } from "./palette-open";
import { paletteAccounts } from "./palette/accounts";
import { EntryCategoryPage, entryOf, EntryPage, useEntryName } from "./palette/entry";
import { PaletteContext, readPage } from "./palette/pages";
import type { LiveRow } from "./palette/pages";
import { RootPage } from "./palette/root";
import { SelectionPage } from "./palette/selection";
import { ThemePage } from "./palette/theme";
import { AccountPage, CategoryPage, MerchantPage } from "./palette/things";

// Their code comes with the settings, which most openings of the palette never reach.
const SettingsPage = lazy(() => import("./palette/settings").then((module) => ({ default: module.SettingsPage })));
const BanksPage = lazy(() => import("./palette/banks").then((module) => ({ default: module.BanksPage })));
const BankConsent = lazy(() =>
    import("@/components/dashboard/settings/banks").then((module) => ({ default: module.BankConsent }))
);

/** A page as it was left: its text and the row it was on, for Back to return to. */
interface Step {
    mark: string | null;
    page: string | null;
    query: string;
}

const close = () => setPaletteOpen(false);

const step = (page: string | null, query = ""): Step => ({ mark: null, page, query });

/** Inside the palette's hotkey scope, which pauses the page's keys while it is open. */
function CloseKey({ onClose }: { onClose: () => void }) {
    useHotkey("Mod+K", onClose);
    return null;
}

function PageRows({ page }: { page: string | null }) {
    if (page === null) {
        return <RootPage />;
    }
    const { id, kind } = readPage(page);
    switch (kind) {
        case "account": {
            return <AccountPage id={id} />;
        }
        case "banks": {
            return <BanksPage />;
        }
        case "category": {
            return <CategoryPage id={id} />;
        }
        case "entry": {
            return <EntryPage id={id} />;
        }
        case "entry-category": {
            return <EntryCategoryPage id={id} />;
        }
        case "merchant": {
            return <MerchantPage name={id} />;
        }
        case "selection":
        case "selection-account":
        case "selection-category":
        case "selection-tag": {
            return <SelectionPage step={kind} />;
        }
        case "settings": {
            return <SettingsPage />;
        }
        case "theme": {
            return <ThemePage />;
        }
        default: {
            return null;
        }
    }
}

interface PageWords {
    /** What its field searches. */
    field: string;
    /** What the trail calls it. */
    title: string;
}

function usePageWords() {
    const { ledger } = useDashboard();
    const entryName = useEntryName();
    const { account, nav } = useIntlayer("dashboard");
    const words = useIntlayer("dashboard-ledger");
    const { appearance } = useIntlayer("dashboard-settings");
    const { palette: shell } = useIntlayer("dashboard-shell");
    const { connectBank, search } = useIntlayer("dashboard-palette");
    return (page: string | null): PageWords => {
        const { id, kind } = page === null ? { id: "", kind: "root" } : readPage(page);
        switch (kind) {
            case "root": {
                return { field: shell.placeholder.value, title: nav.search.value };
            }
            case "account": {
                const found = paletteAccounts(ledger).find((each) => each.id === id);
                return { field: search.actions.value, title: found?.name ?? "" };
            }
            case "banks": {
                return { field: search.banks.value, title: connectBank.value };
            }
            case "category": {
                return { field: search.actions.value, title: ledger.categories.get(id)?.name ?? "" };
            }
            case "entry": {
                const row = entryOf(ledger, id);
                return { field: search.actions.value, title: row === null ? "" : entryName(row) };
            }
            case "merchant": {
                return { field: search.actions.value, title: id };
            }
            case "selection": {
                return { field: search.actions.value, title: words.selection.actions.value };
            }
            case "selection-account": {
                return { field: search.accounts.value, title: words.bulk.setAccount.value };
            }
            case "selection-tag": {
                return { field: search.tags.value, title: words.bulk.addTag.value };
            }
            case "settings": {
                return { field: search.settings.value, title: account.settings.value };
            }
            case "theme": {
                return { field: search.themes.value, title: appearance.theme.value };
            }
            default: {
                return { field: search.categories.value, title: words.bulk.setCategory.value };
            }
        }
    };
}

function Trail({ onBack, titles }: { onBack: (depth: number) => void; titles: readonly string[] }) {
    const { back } = useIntlayer("dashboard-palette");
    const last = titles.length - 1;
    return (
        <nav
            aria-label={back.value}
            data-slot="palette-trail"
            className="text-app-label text-app-ink flex h-9 min-w-0 shrink-0 items-center gap-1 px-3 pt-1.5"
        >
            <button
                aria-label={back.value}
                className="text-muted-foreground hover:text-app-ink rounded-app-xs ms-px grid size-6 shrink-0 place-items-center pointer-coarse:-ms-1.25 pointer-coarse:-me-2 pointer-coarse:size-9"
                onClick={() => onBack(last - 1)}
                type="button"
            >
                <HugeiconsIcon className="rtl:-scale-x-100" icon={ArrowLeft01Icon} size={14} strokeWidth={1.8} />
            </button>
            {titles.map((title, depth) => (
                <Fragment key={depth}>
                    {depth > 0 ? (
                        <HugeiconsIcon
                            className="text-muted-foreground shrink-0 rtl:-scale-x-100"
                            icon={ArrowRight01Icon}
                            size={12}
                            strokeWidth={1.8}
                        />
                    ) : null}
                    {depth === last ? (
                        <span aria-current="page" className="min-w-0 truncate font-medium">
                            {title}
                        </span>
                    ) : (
                        <button
                            className="hover:text-app-tint min-w-0 truncate font-medium"
                            onClick={() => onBack(depth)}
                            type="button"
                        >
                            {title}
                        </button>
                    )}
                </Fragment>
            ))}
        </nav>
    );
}

/** The palette while it is open. A new opening starts over, so what it remembers ends with it. */
function PaletteBody({
    at,
    connectBank,
    createRule,
    input,
}: {
    at: string | null;
    connectBank: (institution: BankInstitution) => void;
    createRule: (picked: readonly FoldedRow[], onCreated?: () => void) => void;
    input: RefObject<HTMLInputElement | null>;
}) {
    const [trail, setTrail] = useState<readonly Step[]>(() => (at === null ? [step(null)] : [step(null), step(at)]));
    /** Which way the last page turned. The page it opened on has not. */
    const [turn, setTurn] = useState<"back" | "in">();
    const [shown, setShown] = useState<{ page: string | null; rows: readonly LiveRow[] }>({ page: null, rows: [] });
    const turned = useRef<Event | null>(null);
    const review = useRef<HTMLDivElement>(null);
    const navigate = useNavigate();
    const { palette: copy } = useIntlayer("dashboard-shell");
    const more = useIntlayer("dashboard-palette");
    const wordsOf = usePageWords();
    const claim = usePaletteClaim();
    const { mark, page, query } = trail.at(-1) ?? step(null);
    const draft = useQuickExpense(page === null ? query : "");
    const rows = shown.page === page ? shown.rows : [];
    // The highlight is ours: the row moved to, else the first one drawn. The kit would pick among the rows of before.
    const active = rows.find((row) => row.value === mark) ?? rows[0];

    // How the last run ended is news once. One that failed stays, to be tried again.
    useOnMount(() => {
        for (const job of [archiveExport, syncNow]) {
            if (job.getState().status === "done") {
                job.clear();
            }
        }
    });

    useOnMount(() => onTyping(() => input.current?.focus({ preventScroll: true })));

    const change = (patch: (last: Step) => Step) =>
        setTrail((steps) => {
            const last = steps.at(-1) ?? step(null);
            const next = patch(last);
            return next === last ? steps : [...steps.slice(0, -1), next];
        });
    const search = (text: string) =>
        change((last) => (last.query === text ? last : { ...last, mark: null, query: text }));
    const moveTo = (value: string | null) => change((last) => (last.mark === value ? last : { ...last, mark: value }));
    const leave = (go: () => void) => {
        close();
        if (claim.leave) {
            claim.leave(go);
        } else {
            go();
        }
    };
    const palette = {
        active: active?.value ?? null,
        close,
        connectBank,
        createRule,
        leave,
        mark: moveTo,
        page,
        query,
        show: (from: string | null, next: readonly LiveRow[]) => setShown({ page: from, rows: next }),
    };
    const words = wordsOf(page);
    return (
        <PaletteContext value={palette}>
            <CloseKey onClose={close} />
            <Command
                // The kit scrolls to the active row. Only a clipped box stays put for a page still on its way in.
                className="h-auto min-h-0 overflow-clip in-data-resizing:flex-auto"
                data-depth={trail.length - 1}
                data-turn={turn}
                filter={false}
                loop
                // Only a turned page slides. A list that returns after a quick expense is just there.
                onAnimationEnd={({ animationName }) => (animationName === "app-palette-in" ? setTurn(undefined) : null)}
                onPagesChange={(pages, { event }) => {
                    turned.current = event ?? null;
                    setTurn(pages.length < trail.length ? "back" : "in");
                    setTrail((steps) =>
                        pages.length < steps.length
                            ? steps.slice(0, pages.length + 1)
                            : [...steps, step(pages.at(-1) ?? null)]
                    );
                }}
                onQueryChange={(text, details) => {
                    // Turning a page, the kit also sets the text it recalls for it. The trail has that, and the kit's
                    // memory is off by a page when the palette opened on one.
                    if (details.event !== undefined && details.event === turned.current) {
                        details.cancel();
                        return;
                    }
                    search(text);
                }}
                onValueChange={(value, { reason }) => {
                    if (reason === "list-navigation" || reason === "item-hover") {
                        moveTo(value);
                    }
                }}
                // Each page's own status says what runs, once and in the person's language.
                pendingAnnouncement=""
                pages={trail.flatMap((each) => (each.page === null ? [] : [each.page]))}
                query={query}
                value={palette.active}
            >
                {page === null ? null : (
                    <Trail
                        onBack={(depth) => {
                            setTurn("back");
                            setTrail((steps) => steps.slice(0, depth + 1));
                            input.current?.focus();
                        }}
                        titles={trail.map((each) => wordsOf(each.page).title)}
                    />
                )}
                <CommandInput
                    aria-label={page === null ? copy.label.value : words.field}
                    onFocus={() => {
                        const early = takeTyped();
                        if (early !== "") {
                            search(query + early);
                        }
                    }}
                    onKeyDown={(event) => {
                        if (event.key !== "Enter") {
                            return;
                        }
                        if (draft) {
                            event.preventDefault();
                            review.current?.querySelector<HTMLElement>("button:enabled, input:enabled")?.focus();
                            return;
                        }
                        if (active?.held) {
                            event.preventDefault();
                        }
                    }}
                    placeholder={words.field}
                    ref={input}
                >
                    <Kbd className="max-sm:hidden pointer-coarse:hidden">Esc</Kbd>
                    <button
                        aria-label={more.close.value}
                        className="text-muted-foreground hover:text-app-ink -me-2 hidden size-11 shrink-0 place-items-center max-sm:grid pointer-coarse:grid"
                        onClick={close}
                        type="button"
                    >
                        <HugeiconsIcon icon={Cancel01Icon} size={18} strokeWidth={1.8} />
                    </button>
                </CommandInput>
                {draft ? null : (
                    // Holds the panel open while a page's code loads, so it does not fold up and out again.
                    <Suspense fallback={<div className="h-48" data-page="loading" data-slot="palette-page" />}>
                        <PageRows page={page} />
                    </Suspense>
                )}
            </Command>
            {draft ? (
                <div ref={review} className="app-row-in min-h-0 overflow-y-auto motion-reduce:animate-none">
                    <div className="p-4">
                        <QuickExpenseReview
                            key={query}
                            inline
                            draft={draft}
                            onSaved={close}
                            onCancel={() => {
                                search("");
                                input.current?.focus();
                            }}
                        />
                    </div>
                    <div className="border-app-rule border-t p-2">
                        <Button
                            type="button"
                            variant="ghost"
                            className="w-full justify-start"
                            onClick={() => {
                                leave(() => {
                                    void navigate({
                                        search: (prev) => ({ accounts: prev.accounts, q: query.trim() }),
                                        to: "/transactions",
                                    });
                                });
                            }}
                        >
                            <HugeiconsIcon icon={Search01Icon} strokeWidth={1.5} />
                            <span className="truncate">{copy.findIn({ name: query.trim() })}</span>
                        </Button>
                    </div>
                </div>
            ) : null}
        </PaletteContext>
    );
}

/** Stays mounted after its first opening, so the dialogs it leads to outlive it. */
export function CommandPalette() {
    const { at, open } = usePaletteOpening();
    const [opening, setOpening] = useState({ at, count: 0, open });
    if (opening.open !== open) {
        setOpening(open ? { at, count: opening.count + 1, open } : { ...opening, open });
    }
    const input = useRef<HTMLInputElement>(null);
    const { palette: copy } = useIntlayer("dashboard-shell");
    const [rule, setRule] = useState<{ onCreated?: () => void; picked: readonly FoldedRow[] } | null>(null);
    const [bank, setBank] = useState<{ count: number; institution: BankInstitution } | null>(null);
    return (
        <>
            <CommandDialog
                className="top-[min(8.5rem,12dvh)] max-h-[84dvh] overflow-y-auto"
                description={copy.placeholder.value}
                // A page's Back button comes before the field. On touch the dialog takes it: no keyboard comes up.
                initialFocus={() => (window.matchMedia("(pointer: coarse)").matches ? null : input.current)}
                onOpenChange={(next) => setPaletteOpen(next)}
                open={open}
                sheet
                title={copy.label.value}
            >
                <PaletteBody
                    at={opening.at}
                    connectBank={(institution) => setBank((last) => ({ count: (last?.count ?? 0) + 1, institution }))}
                    createRule={(picked, onCreated) => setRule({ onCreated, picked })}
                    input={input}
                    key={opening.count}
                />
            </CommandDialog>
            {rule ? (
                <RuleDialog
                    onCreated={() => {
                        rule.onCreated?.();
                        setRule(null);
                    }}
                    onOpenChange={(next) => {
                        if (!next) {
                            setRule(null);
                        }
                    }}
                    open
                    picked={rule.picked}
                />
            ) : null}
            {bank ? (
                <Suspense fallback={null}>
                    <BankConsent institution={bank.institution} key={bank.count} />
                </Suspense>
            ) : null}
        </>
    );
}
