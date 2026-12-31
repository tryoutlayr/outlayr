import { api } from "@outlayr/backend/convex/_generated/api";
import type { LedgerOpening } from "@outlayr/money/ledger-view";
import { useEventListener, useMirror, useOnMount, useOnUnmount, useTimers } from "@outlayr/shared/lifecycle";
import { HotkeysProvider, useHotkey } from "@tanstack/react-hotkeys";
import { useQuery } from "@tanstack/react-query";
import {
    Navigate,
    Outlet,
    createFileRoute,
    redirect,
    useLocation,
    useMatch,
    useNavigate,
    useRouter,
} from "@tanstack/react-router";
import type { ErrorComponentProps } from "@tanstack/react-router";
import { ConvexError } from "convex/values";
import { Suspense, lazy, useId, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { SignupProductNewsGate } from "@/components/account/product-news";
import { BrandPage, Centered, SessionEmail } from "@/components/brand-page";
import { AccountFlowsProvider } from "@/components/dashboard/accounts/flows";
import { usePageTitle } from "@/components/dashboard/home/format";
import { DashboardPending } from "@/components/dashboard/pending";
import { DashboardContext, filtersOf } from "@/components/dashboard/shell/dashboard";
import type { DashboardFilters } from "@/components/dashboard/shell/dashboard";
import { dashboardSearch, searchPatch } from "@/components/dashboard/shell/filters";
import type { DashboardSearch, FilterPatch } from "@/components/dashboard/shell/filters";
import { NoticesProvider } from "@/components/dashboard/shell/notifications";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { usePaletteClaim } from "@/components/dashboard/shell/palette-claim";
import { setPaletteOpen, usePaletteOpening } from "@/components/dashboard/shell/palette-open";
import { DashboardShell } from "@/components/dashboard/shell/shell";
import { StatusBarsProvider, SyncCard } from "@/components/dashboard/shell/status";
import { Brand } from "@/components/logo-mark";
import { useCanGoBack } from "@/components/slot-error";
import { Button } from "@/components/ui/button";
import { ErrorDetails, LoadError, StaleLine, useKeptFailure } from "@/components/ui/load-error";
import { OverlayHotkeys, PALETTE_SCOPE } from "@/components/ui/overlay-hotkeys";
import { RecoveryMessage, useQueryRecovery } from "@/components/ui/recovery";
import { Table, TableBody } from "@/components/ui/table";
import { toast } from "@/components/ui/toast";
import {
    emailSourcesQuery,
    joinedProfilesQuery,
    limitsQuery,
    moveQuestionsQuery,
    offerProfile,
    profileMembersQuery,
} from "@/lib/account-state";
import { accountFigures, accountViews, currentFigures, overviewOf } from "@/lib/account-view";
import { useBankBalanceRefresh } from "@/lib/bank-balance-refresh";
import { CHECKOUT_CONFIRMED, HELD_STATES, confirmCheckout, confirmationOptions, usePurchaseBusy } from "@/lib/billing";
import { warmOnIntent } from "@/lib/chunk-reload";
import { convexClient } from "@/lib/convex";
import { prepareLedger } from "@/lib/dashboard-series-ledger";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { serverSeeds } from "@/lib/db";
import { ERASE_UNKNOWN, browserMark, hearErasure, pageMark, subscribeMarks } from "@/lib/erasure-mark";
import { errorRef, failedAt } from "@/lib/error-ref";
import { watchKeyboardInset } from "@/lib/keyboard-inset";
import { leaveSession } from "@/lib/leave-session";
import type { LedgerBooks } from "@/lib/ledger-books";
import { ledgerCommitter } from "@/lib/ledger-committer";
import {
    keepLedgerHistory,
    ledgerSync,
    markLanded,
    preloadLedger,
    useLedgerBooks,
    useRatedBooks,
} from "@/lib/ledger-db";
import { serverLedger } from "@/lib/ledger-server";
import { claimHomeZone } from "@/lib/ledger-settings";
import type { PulledPage } from "@/lib/ledger-sync";
import { lightPathOf } from "@/lib/ledger-window";
import { profileOf } from "@/lib/ledger-write";
import { viewCovered } from "@/lib/light-views";
import { viewTransition } from "@/lib/motion";
import { lacksStartingCategories, onboardingGate, readProgress, subscribeProgress } from "@/lib/onboarding";
import { closePaywall, openPaywall, usePaywallTrigger } from "@/lib/paywall-trigger";
import { prefetchProductNews } from "@/lib/product-news";
import { currentProfileId, profileScript } from "@/lib/profile";
import { joinedProfileLost } from "@/lib/profile-access";
import { forgetProfileCookie } from "@/lib/profile-cookie";
import { noteProfileLost, profileLossCode, takeDeletedProfile, takeProfileLost } from "@/lib/profile-loss";
import { activeProfileOf, profilesOf, profilesQuery } from "@/lib/profile-registry";
import { removeProfileAndSwitch } from "@/lib/profile-switch";
import { remember } from "@/lib/remember";
import { currentToken, onSessionChange, primeSession, userOf } from "@/lib/session";
import { currentSidebarCollapsed } from "@/lib/sidebar-state";
import { watchSync } from "@/lib/sync-status";
import { forgetProfileUnsent, dropOldCopy, forgetLedger } from "@/lib/unsent";
import { currentViewportWidth } from "@/lib/viewport";

const Paywall = lazy(async () => {
    const { Paywall: page } = await import("@/components/dashboard/paywall/paywall");
    return { default: page };
});
const RefusedPaywall = lazy(async () => {
    const { RefusedPaywall: dialog } = await import("@/components/dashboard/paywall/refused");
    return { default: dialog };
});
const loadCommandPalette = () => import("@/components/dashboard/shell/command-palette");
const CommandPalette = lazy(async () => {
    const { CommandPalette: palette } = await loadCommandPalette();
    return { default: palette };
});
const StartingCategories = lazy(async () => {
    const { StartingCategories: restore } = await import("@/components/dashboard/shell/starting-categories");
    return { default: restore };
});
const ErasedLedger = lazy(async () => {
    const { ErasedLedger: follower } = await import("@/components/dashboard/shell/erased-ledger");
    return { default: follower };
});
const RoutePending = lazy(async () => {
    const { RoutePending: pending } = await import("@/components/dashboard/route-pending");
    return { default: pending };
});

export const Route = createFileRoute("/_account/_app")({
    component: App,
    errorComponent: NotSynced,
    validateSearch: dashboardSearch,
    staleTime: Number.POSITIVE_INFINITY,
    loader: async ({ context, location }) => {
        const asOf = Date.now();
        const token = context.token ?? (await currentToken(context.session));
        if (!token) {
            throw redirect({ search: { redirect: location.href }, to: "/login" });
        }
        primeSession(context.session, token);
        const userId = userOf(token);
        const sidebarCollapsed = currentSidebarCollapsed();
        const viewportWidth = currentViewportWidth();
        const requestedProfileId = currentProfileId();
        let activeProfileId = requestedProfileId;
        let lostProfileId: string | null = null;
        let opening: LedgerOpening | null = null;
        let productNewsChecked = false;
        let profileLocked = false;
        let ratesPublic = false;
        try {
            if (import.meta.env.SSR) {
                const path = lightPathOf(location.pathname, location.searchStr);
                const news = context.convexQueryClient?.serverHttpClient
                    ? prefetchProductNews(context.queryClient, context.convexQueryClient.serverHttpClient)
                    : Promise.resolve(false);
                // The caps read Pro before the first click, so it loads beside the ledger, not after it.
                const [seed, , checked] = await Promise.all([
                    serverLedger(token, path ? { asOf, path } : null, requestedProfileId),
                    context.queryClient.prefetchQuery(limitsQuery),
                    news,
                    // Both change what the first paint counts and names, so they load beside the ledger too.
                    context.queryClient.prefetchQuery(moveQuestionsQuery),
                    ...(location.pathname === "/transactions"
                        ? [context.queryClient.prefetchQuery(emailSourcesQuery)]
                        : []),
                ]);
                productNewsChecked = checked;
                ({ opening, profileId: activeProfileId, lostProfileId, profileLocked, ratesPublic } = seed);
                if (seed.paywalled) {
                    return {
                        asOf,
                        lostProfileId,
                        opening: null,
                        productNewsChecked,
                        profileId: activeProfileId,
                        profileLocked,
                        ratesPublic,
                        sidebarCollapsed,
                        synced: false,
                        userId,
                        viewportWidth,
                    };
                }
                if (seed.accountView) {
                    accountViews.set(context.dbClient, seed.accountView);
                }
                serverSeeds.set(context.dbClient, seed.collections);
                offerProfile(context.queryClient, seed.profile);
                context.queryClient.setQueryData(profilesQuery.queryKey, seed.profiles);
                if (seed.joined !== null) {
                    context.queryClient.setQueryData(joinedProfilesQuery.queryKey, seed.joined);
                }
                if (seed.profileId !== null && seed.members !== null) {
                    context.queryClient.setQueryData(profileMembersQuery(seed.profileId).queryKey, seed.members);
                }
            } else {
                await preloadLedger(context.dbClient);
            }
        } catch (error) {
            if (error instanceof Error && proRequired(error)) {
                return {
                    asOf,
                    lostProfileId,
                    opening: null,
                    productNewsChecked,
                    profileId: activeProfileId,
                    profileLocked: false,
                    ratesPublic: false,
                    sidebarCollapsed,
                    synced: false,
                    userId,
                    viewportWidth,
                };
            }
            throw error;
        }
        return {
            asOf,
            lostProfileId,
            opening,
            productNewsChecked,
            profileId: activeProfileId,
            profileLocked,
            ratesPublic,
            sidebarCollapsed,
            synced: true,
            userId,
            viewportWidth,
        };
    },
    pendingComponent: Pending,
    pendingMinMs: 0,
    pendingMs: 0,
    head: ({ loaderData }) => ({
        scripts: [{ children: profileScript(loaderData?.profileId ?? null, loaderData?.ratesPublic ?? false) }],
    }),
});

/** Charts here move to the new period themselves. A crossfade would lay a still copy of the old one over them. */
const CHARTS_TRAVEL = /^\/(?:budgets|insights\/(?:breakdown|cash-flow|recap|year))/u;

function App() {
    const { lostProfileId, productNewsChecked, synced } = Route.useLoaderData();
    const { checkout, restore } = Route.useSearch();
    if (!synced) {
        return (
            <>
                <LostProfile profileId={lostProfileId} />
                {lostProfileId === null ? <ProfileLostNotice /> : null}
                <Suspense fallback={<AccessPending />}>
                    <Paywall checkout={checkout} restore={restore} />
                </Suspense>
            </>
        );
    }
    return (
        <SignupProductNewsGate checked={productNewsChecked} fallback={<AccessPending />}>
            <Ledgered />
        </SignupProductNewsGate>
    );
}

const onOnboarding = (pathname: string) => pathname.startsWith("/onboarding");
// Undefined means "not read yet": the server has no localStorage, and guessing null
// would bounce a mid-flow reload through the dashboard.
const noProgress = () => undefined;

function Ledgered() {
    const { profileId, userId } = Route.useLoaderData();
    const books = useLedgerBooks();
    const progress = useSyncExternalStore(subscribeProgress, () => readProgress(userId), noProgress);
    const onboarding = useLocation({ select: (location) => onOnboarding(location.pathname) });
    const gate = onboardingGate(progress, books, profileId, onboarding);
    if (gate === "pending") {
        return <AccessPending />;
    }
    if (gate === "onboarding" && !onboarding) {
        return <Navigate replace search to="/onboarding" />;
    }
    if (gate === "dashboard" && onboarding) {
        return <Navigate replace to="/" />;
    }
    return (
        <LiveDashboard bare={onboarding} books={books}>
            <Outlet />
        </LiveDashboard>
    );
}

function Unlocked() {
    const search = Route.useSearch();
    // The Plan page confirms the checkouts that return to it, with their pending and declined states in place.
    const onPlan = useMatch({ from: "/_account/_app/settings/plan", shouldThrow: false }) !== undefined;
    const checkout = onPlan ? undefined : search.checkout;
    const { restore } = search;
    const navigate = useNavigate();
    const { locale } = useLocale();
    const { bankSyncNotYet, bankSyncOn, managePlan, proIsOn, proIsOnTrial } = useIntlayer("paywall");
    const sessionId = checkout !== undefined && checkout !== CHECKOUT_CONFIRMED ? checkout : null;
    const unlocked = useQuery({
        enabled: checkout !== undefined || restore !== undefined,
        queryFn: async () => {
            const confirmation = sessionId === null ? "unlocked" : await confirmCheckout(sessionId);
            if (confirmation === "unconfirmed") {
                return false;
            }
            const plan = await convexClient().action(api.billing.plan, {});
            const trialEnds =
                plan?.state === "trial" && plan.expiresAtMs !== null
                    ? new Date(plan.expiresAtMs).toLocaleDateString(locale, { day: "numeric", month: "short" })
                    : null;
            const addOn = plan?.addOn ?? null;
            const bankSync = addOn !== null && HELD_STATES.has(addOn.state);
            const action = {
                label: managePlan.value,
                // A returned promise would hold the toast until the route had loaded.
                onAction: () => {
                    void navigate({ to: "/settings/plan" });
                },
            };
            if (bankSync || plan?.tier === "pro_banking") {
                toast.success(bankSyncOn.value, { action });
            } else if (sessionId !== null && (confirmation !== "unlocked" || addOn !== null)) {
                toast.warning(bankSyncNotYet.value, { action });
            } else {
                toast.success(trialEnds === null ? proIsOn.value : proIsOnTrial({ date: trialEnds }).value, { action });
            }
            await navigate({
                replace: true,
                search: ({ checkout: _checkout, restore: _restore, ...rest }) => rest,
                to: ".",
            });
            return true;
        },
        queryKey: ["billing", "confirm", checkout, "unlocked", restore],
        ...confirmationOptions,
    });
    const { error } = useKeptFailure(unlocked.error, unlocked.isFetching);
    if (error === null && unlocked.data !== false) {
        return null;
    }
    return <CheckoutRetry error={error} onRetry={() => unlocked.refetch()} restored={restore !== undefined} />;
}

function CheckoutRetry({ error, onRetry, restored }: { error: Error | null; onRetry: () => void; restored: boolean }) {
    const paywall = useIntlayer("paywall");
    const copy = useIntlayer("recovery");
    const recovery = useQueryRecovery(error);
    const busy = usePurchaseBusy();
    return (
        <div className="border-border text-app-label flex min-h-10 flex-wrap items-center gap-2 border-b py-1.5 ps-4 pe-2">
            <output className="min-w-0 flex-1">
                {restored ? paywall.restoreNotConfirmed : paywall.notConfirmed}{" "}
                {recovery.failure ? <RecoveryMessage failure={recovery.failure} provider="billing" /> : null}
            </output>
            <Button disabled={busy || recovery.limited} onClick={onRetry} size="sm" variant="ghost">
                {copy.retry}
            </Button>
        </div>
    );
}

function AccessPending() {
    return (
        <main aria-busy="true" className="app-shell bg-app-bg grid min-h-dvh lg:grid-cols-2">
            <div className="flex flex-col gap-8 px-4 py-5 sm:px-11 sm:py-9">
                <Brand />
                <div aria-hidden="true" className="m-auto flex w-full max-w-100 flex-col gap-4 pb-14">
                    <div className="bg-app-rule rounded-app-sm h-6 w-2/3" />
                    <div className="bg-app-rail rounded-app-sm h-3 w-full" />
                    <div className="bg-app-rail rounded-app-sm h-3 w-4/5" />
                    <div className="bg-app-rule rounded-app-md mt-2 h-11" />
                </div>
            </div>
            <div aria-hidden="true" className="bg-app-rail hidden items-center px-12 lg:flex">
                <div className="bg-app-bg border-app-rule rounded-app-xl mx-auto w-full max-w-130 border px-5">
                    {["w-1/2", "w-2/5", "w-1/3", "w-3/5"].map((width) => (
                        <div className="border-app-rule flex justify-between border-b py-5 last:border-0" key={width}>
                            <span className={`bg-app-rule rounded-app-sm h-3 ${width}`} />
                            <span className="bg-app-rule rounded-app-sm h-3 w-1/5" />
                        </div>
                    ))}
                </div>
            </div>
        </main>
    );
}

function Pending() {
    const onboarding = useLocation({ select: (location) => onOnboarding(location.pathname) });
    if (onboarding) {
        return <AccessPending />;
    }
    // RoutePending is lazy and this renders as a Suspense fallback; a fallback that suspends with no boundary
    // of its own suspends the boundary above it, taking the outgoing page down too.
    return (
        <Suspense fallback={null}>
            <RoutePending />
        </Suspense>
    );
}

const MIN_WAIT_MS = 15_000;

function useTurnover(nextChangeAt: number, advance: (asOf: number) => void) {
    const timers = useTimers();
    useMirror([advance, nextChangeAt], () => {
        let stop: () => void = () => undefined;
        const arm = (delay: number) => {
            stop = timers.after(delay, () => {
                advance(Date.now());
                arm(MIN_WAIT_MS);
            });
        };
        arm(Math.max(nextChangeAt - Date.now(), 0));
        return () => stop();
    });
    useEventListener(
        (listener) => {
            document.addEventListener("visibilitychange", listener);
            return () => document.removeEventListener("visibilitychange", listener);
        },
        () => {
            if (document.visibilityState === "visible" && Date.now() >= nextChangeAt) {
                advance(Date.now());
            }
        }
    );
}

function useLiveLedger(userId: string | undefined, onLanded: (outcome: "landed" | Error) => void) {
    const { dbClient } = Route.useRouteContext();
    const router = useRouter();
    const retry = () => {
        const landing = preloadLedger(dbClient).then(async () => {
            await ledgerSync(dbClient).landed();
            markLanded(dbClient);
            onLanded("landed");
            // A shared profile's zone belongs to its owner.
            if (profileOf(dbClient) === null) {
                try {
                    await claimHomeZone(dbClient);
                } catch {
                    // The ledger keeps its offset; the next load claims again.
                }
            }
        });
        return landing.catch(async (error) => {
            // Only a refusal reloads: a server that stays busy past the retries leaves the rendered rows on screen.
            if (error instanceof ConvexError) {
                if (profileLossCode(error) === null) {
                    await router.invalidate();
                }
                return;
            }
            onLanded(error instanceof Error ? error : new Error("The ledger did not land", { cause: error }));
        });
    };
    useMirror([dbClient, onLanded, router, userId], () => {
        dropOldCopy();
        watchSync(convexClient());
        void ledgerCommitter(dbClient, userId).resume();
        retry();
        const stops = [
            onSessionChange(() => {
                leaveSession();
                return forgetLedger().finally(() => window.location.reload());
            }),
            keepLedgerHistory(dbClient),
            watchKeyboardInset(),
        ];
        return () => {
            for (const stop of stops) {
                stop?.();
            }
        };
    });
    return retry;
}

function LostProfile({ profileId }: { profileId: string | null }) {
    const { removed } = useIntlayer("profile-sharing");
    const { deleted } = useIntlayer("profiles");
    useOnMount(() => {
        const deletedId = takeDeletedProfile(profileId);
        const lostId = deletedId ?? profileId;
        if (lostId === null) {
            return;
        }
        takeProfileLost();
        forgetProfileUnsent(lostId);
        forgetProfileCookie({ data: { profileId: lostId } }).catch(() => undefined);
        if (deletedId === null) {
            toast.error(removed.value);
        } else {
            toast.success(deleted.value);
        }
    });
    return null;
}

const closePalette = () => setPaletteOpen(false);

/** Holds the page's own keys while the palette loads. The text typed is kept for its field. */
function PaletteLoading() {
    useHotkey("Escape", closePalette);
    useHotkey("Mod+K", closePalette);
    return null;
}

/** Mounted from its first open on, so closing it still plays and a page that never opens it never downloads it. */
function Palette() {
    const { open } = usePaletteOpening();
    const [opened, setOpened] = useState(open);
    useOnMount(() => warmOnIntent(loadCommandPalette));
    // Left while it loads, it would keep the keys of the next page for a field that never comes.
    useOnUnmount(closePalette);
    if (open && !opened) {
        setOpened(true);
    }
    const loading = open ? (
        <OverlayHotkeys>
            <PaletteLoading />
        </OverlayHotkeys>
    ) : null;
    return opened ? (
        <Suspense fallback={loading}>
            <CommandPalette />
        </Suspense>
    ) : null;
}

/** The palette is off the first paint, so the key that opens it lives here; the open palette closes itself. */
function PaletteHotkey() {
    const { open } = usePaletteOpening();
    const { selection } = usePaletteClaim();
    useHotkey("Mod+K", () => setPaletteOpen(true, selection ? "selection" : null), { enabled: !open });
    return null;
}

function ProfileLostNotice() {
    const { removed } = useIntlayer("profile-sharing");
    useOnMount(() => {
        if (takeProfileLost()) {
            toast.error(removed.value);
        }
    });
    return null;
}

// Later calls take the ledger, so the compiler can't give it or the filters a slot of their own. Without these
// caches, every render of this root would hand each dashboard consumer a fresh ledger and filters.
const ledgerMemo = new WeakMap<LedgerBooks, { asOf: number; ledger: Ledger; opening: LedgerOpening | null }>();
const filtersMemo = new WeakMap<Ledger, Map<string, DashboardFilters>>();

function ledgerAt(books: LedgerBooks, asOf: number, opening: LedgerOpening | null) {
    const kept = ledgerMemo.get(books);
    if (kept?.asOf === asOf && kept.opening === opening) {
        return kept.ledger;
    }
    const ledger = prepareLedger(books, asOf, opening);
    ledgerMemo.set(books, { asOf, ledger, opening });
    return ledger;
}

function ledgerFilters(search: Pick<DashboardSearch, "accounts" | "category" | "period" | "range">, ledger: Ledger) {
    const { accounts, category, period, range } = search;
    let memo = filtersMemo.get(ledger);
    if (memo === undefined) {
        memo = new Map();
        filtersMemo.set(ledger, memo);
    }
    return remember(memo, JSON.stringify([accounts, category, period, range]), () =>
        filtersOf({ accounts, category, period, range }, ledger)
    );
}

const everyErase = () => Number.POSITIVE_INFINITY;

/** An erase of everything, from here or another device, that this page has not dealt with yet. */
function useErasure(userId: string | undefined, registry: PulledPage | null | undefined) {
    const at = registry && registry.erasedAt !== ERASE_UNKNOWN ? (registry.erasedAt ?? 0) : null;
    const [opened, setOpened] = useState(at);
    if (opened === null && at !== null) {
        setOpened(at);
    }
    const byPage = useSyncExternalStore(subscribeMarks, pageMark, everyErase);
    const byBrowser = useSyncExternalStore(
        subscribeMarks,
        () => (userId === undefined ? 0 : browserMark(userId)),
        everyErase
    );
    const isNews = at !== null && opened !== null && at > opened;
    const owed = at !== null && at > byPage && (isNews || at > byBrowser) ? at : null;
    useMirror([owed], () => {
        if (owed !== null) {
            hearErasure(owed);
        }
    });
    return owed === null ? null : { at: owed, isNews };
}

function LiveDashboard({ bare, books: synced, children }: { bare: boolean; books: LedgerBooks; children: ReactNode }) {
    const loaded = Route.useLoaderData();
    const books = useRatedBooks(synced);
    useBankBalanceRefresh();
    // A lapsed Pro lands on Personal, and the cookie's profile stays selected for after they upgrade.
    useOnMount(() => {
        if (loaded.profileLocked) {
            openPaywall("profiles");
        }
    });
    const registry = useQuery(profilesQuery);
    const joined = useQuery(joinedProfilesQuery);
    const profiles = profilesOf(registry.data);
    const active = activeProfileOf(profiles, loaded.profileId);
    const joinedLost = joinedProfileLost(joined.data, loaded.profileId);
    const erasure = useErasure(loaded.userId, registry.data);
    // A null registry is signed out or unknown, so it never says the profile was removed.
    const registryKnown = registry.isSuccess && registry.data != null;
    useMirror([active, erasure === null, joined.isSuccess, joinedLost, loaded.profileId, registryKnown], () => {
        // An erase says for itself what became of the open profile.
        if (
            erasure === null &&
            registryKnown &&
            joined.isSuccess &&
            joinedLost &&
            loaded.profileId !== null &&
            active === null
        ) {
            noteProfileLost();
            void removeProfileAndSwitch(loaded.profileId);
        }
    });
    const search = Route.useSearch();
    const navigate = useNavigate();
    const [asOf, setAsOf] = useState(loaded.asOf);
    const [landing, setLanding] = useState<"landed" | Error | null>(null);
    const opening = landing === "landed" ? null : loaded.opening;
    // Not deferred: writers below derive rows from this ledger, and a snapshot trailing sync drops or reverts them.
    const { dbClient } = Route.useRouteContext();
    const view = accountViews.get(dbClient);
    const saved = view && currentFigures(view, books, asOf);
    const ledger = saved ? { ...saved.ledger, books, now: asOf } : ledgerAt(books, asOf, opening);
    const figures = saved ?? (view && accountFigures(view, ledger));
    const overview = figures?.overview ?? overviewOf(ledger);
    useTurnover(overview.nextChangeAt, setAsOf);
    const retryLanding = useLiveLedger(loaded.userId, setLanding);
    const [retrying, setRetrying] = useState(false);
    const retryStale = () => {
        setRetrying(true);
        void retryLanding().finally(() => setRetrying(false));
    };
    const filters = ledgerFilters(search, ledger);
    const pathname = useLocation({ select: (location) => location.pathname });
    const pageSearch = useLocation({ select: (location) => location.search });
    const [stranded, setStranded] = useState(false);
    const waiting =
        ledger.opening !== null &&
        (stranded || !viewCovered(ledger, pathname === "/" ? filters.range : filters.period, pathname, pageSearch));
    let content: ReactNode = children;
    if (waiting) {
        content = <DashboardPending />;
        if (landing instanceof Error) {
            content = <FirstLoadFailed error={landing} />;
        }
    }
    const staleLanding = !waiting && landing instanceof Error ? landing : null;
    const dashboard = {
        ...(figures && pathname === "/accounts" && { accountWorth: figures.worth }),
        filters,
        ledger,
        overview,
        strand: () => setStranded(true),
        setFilters: (patch: FilterPatch) =>
            navigate({
                resetScroll: false,
                search: (prev) => ({ ...prev, ...searchPatch(patch) }),
                to: ".",
                viewTransition:
                    ("period" in patch || "range" in patch) && !CHARTS_TRAVEL.test(pathname)
                        ? viewTransition("dissolve")
                        : undefined,
            }),
    };
    return (
        <DashboardContext value={dashboard}>
            <StatusBarsProvider>
                <NoticesProvider>
                    <DashboardShell bare={bare}>
                        <Unlocked />
                        <AccountFlowsProvider>
                            {staleLanding ? (
                                <StaleLine
                                    at={loaded.asOf}
                                    error={staleLanding}
                                    onRetry={retryStale}
                                    retrying={retrying}
                                />
                            ) : null}
                            {content}
                            <HotkeysProvider scope={PALETTE_SCOPE}>
                                <PaletteHotkey />
                            </HotkeysProvider>
                            <LimitPaywallHost />
                            <Palette />
                            <SyncCard />
                            {landing === "landed" && loaded.profileId === null && lacksStartingCategories(books) ? (
                                <Suspense fallback={null}>
                                    <StartingCategories />
                                </Suspense>
                            ) : null}
                            {erasure === null || loaded.userId === undefined ? null : (
                                <Suspense fallback={null}>
                                    <ErasedLedger {...erasure} userId={loaded.userId} />
                                </Suspense>
                            )}
                            <LostProfile profileId={loaded.lostProfileId} />
                            <ProfileLostNotice />
                        </AccountFlowsProvider>
                    </DashboardShell>
                </NoticesProvider>
            </StatusBarsProvider>
        </DashboardContext>
    );
}

const proRequired = (error: Error) =>
    (error instanceof ConvexError ? String(error.data) : error.message).includes("Pro is required");

const startOver = () => window.location.reload();

/** The paywall's surface lands later; until then every cap only sends the plan page the reason it opened. */
function LimitPaywallHost() {
    const open = usePaywallTrigger();
    const navigate = useNavigate();
    useMirror([open], () => {
        if (open === null || open.via !== "plan") {
            return;
        }
        closePaywall();
        void navigate({ search: { reason: open.trigger }, to: "/settings/plan" });
    });
    if (open === null || open.via !== "refused") {
        return null;
    }
    return (
        <Suspense fallback={null}>
            <RefusedPaywall onClose={closePaywall} trigger={open.trigger} />
        </Suspense>
    );
}

/** The first load that could not cover the view: the real page bar, then the table's message row and Retry. */
function FirstLoadFailed({ error }: { error: Error }) {
    const title = usePageTitle();
    const { ledgerFirst } = useIntlayer("dashboard-shell").loadError;
    const { title: loadTitle } = useIntlayer("not-synced");
    return (
        <>
            <PageBar title={title} />
            <Table variant="flush">
                <TableBody>
                    <LoadError
                        error={error}
                        kind="row"
                        onRetry={startOver}
                        retrying={false}
                        title={loadTitle}
                        works={ledgerFirst}
                    />
                </TableBody>
            </Table>
        </>
    );
}

function NotSynced({ error }: ErrorComponentProps) {
    const { checkout, restore } = Route.useSearch();
    const failure = error instanceof Error ? error : new Error(String(error));
    if (proRequired(failure)) {
        return (
            <Suspense fallback={<AccessPending />}>
                <Paywall checkout={checkout} restore={restore} />
            </Suspense>
        );
    }
    return <LedgerFailure error={failure} />;
}

function LedgerFailure({ error }: { error: Error }) {
    const copy = useIntlayer("not-synced");
    const { crash, loadError, lost } = useIntlayer("dashboard-shell");
    const router = useRouter();
    const canGoBack = useCanGoBack();
    const detailsId = useId();
    const [expanded, setExpanded] = useState(false);
    // Support needs the time of the failure even if Details is opened much later.
    failedAt(error);
    return (
        <BrandPage actions={<SessionEmail />}>
            <Centered className="max-w-110">
                <div className="app-rise-in flex flex-col gap-4 wrap-anywhere">
                    <div className="flex flex-col gap-3" role="alert">
                        <p className="text-muted-foreground text-app-label font-mono select-all">
                            {crash.ref({ id: errorRef(error) })}
                        </p>
                        <h1 className="text-app-heading sm:text-app-figure font-semibold">{copy.title}</h1>
                        <p className="text-app-body text-muted-foreground">{copy.body}</p>
                    </div>
                    <Button onClick={startOver} size="lg">
                        {copy.retry}
                    </Button>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        {canGoBack ? (
                            <Button onClick={() => router.history.back()} variant="outline">
                                {lost.back}
                            </Button>
                        ) : null}
                        <Button
                            aria-controls={detailsId}
                            aria-expanded={expanded}
                            onClick={() => setExpanded((open) => !open)}
                            variant="ghost"
                        >
                            {expanded ? loadError.hideDetails : loadError.details}
                        </Button>
                    </div>
                    {expanded ? <ErrorDetails className="px-0" error={error} id={detailsId} works={copy.body} /> : null}
                </div>
            </Centered>
        </BrandPage>
    );
}
