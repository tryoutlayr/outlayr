import { useAtomValue } from "@effect/atom-react/Hooks";
import { RegistryContext } from "@effect/atom-react/RegistryContext";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { router } from "expo-router";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { use, useRef, useState } from "react";
import type { ReactNode, Ref } from "react";
import { AccessibilityInfo, Alert, Platform, View } from "react-native";
import type { ScrollViewInstance } from "react-native";
import Animated, { FadeIn, LinearTransition, useReducedMotion } from "react-native-reanimated";

import { ProviderSignInButtons } from "@/components/account/provider-sign-in-buttons";
import { InlineFailure } from "@/components/form/inline-failure";
import { LinkRow } from "@/components/list/list-row";
import { AccountPlan } from "@/components/settings/account-plan";
import { AreaPicture } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { InviteClaimed } from "@/components/settings/invite-claimed";
import { InviteFriendsRow } from "@/components/settings/invite-row";
import { SettingsCard } from "@/components/settings/settings-card";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useDatabase, useLocalData } from "@/contexts/local-data-context";
import { useSyncStatus } from "@/data/use-sync-status";
import { accountLabel } from "@/domain/account";
import type { AccountUser } from "@/domain/account";
import { syncStatusLabel } from "@/domain/sync-status";
import { useEverythingSynced } from "@/hooks/use-everything-synced";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import type { AccountLifecycleAction } from "@/lib/account-lifecycle";
import { authClient, useAuthClientSession } from "@/lib/auth-client";
import { useAuthSession } from "@/lib/auth-session";
import { resumePersistedCloudDeletion } from "@/lib/deletion-resume";
import { useMirror, useOnUnmount } from "@/lib/lifecycle";
import { resetAnalyticsIdentity } from "@/lib/posthog";
import { appRuntime } from "@/lib/runtime";
import { SecureStorageError } from "@/lib/secure-storage";
import { useHaptics } from "@/lib/use-haptics";
import { useProviderSignIn } from "@/lib/use-provider-sign-in";
import { useInDetailPane } from "@/navigation/list-detail";
import { usePageRouter } from "@/navigation/page-router";
import { accountExitAtom, accountExitFailure } from "@/state/account-exit";
import type { AccountExitFailure } from "@/state/account-exit";
import { SILENT } from "@/state/atom-command";
import { deleteAccountCommand, signOutCommand } from "@/state/cloud-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { EASE_OUT } from "@/theme/motion";

import { AccountOri } from "./account-ori";

type AuthClient = NonNullable<typeof authClient>;

const FAILURE_COPY = {
    delete: { detail: "settings.account.deleteFailed", title: "settings.account.deleteFailedTitle" },
    device: { detail: "recovery.incompleteBody", title: "settings.account.resetFailedTitle" },
    signOut: { detail: "settings.account.signOutFailed", title: "settings.account.signOutFailedTitle" },
} as const satisfies Record<AccountExitFailure, { detail: TranslationKey; title: TranslationKey }>;

const MAKE_ROOM = LinearTransition.duration(220).easing(EASE_OUT);

const openLedger = () => router.dismissTo("/");
const stay = () => undefined;

const resumeDeletionAtom = appRuntime
    .atom(
        resumePersistedCloudDeletion().pipe(
            Effect.uninterruptible,
            Effect.tap((resumed) => (resumed ? Effect.sync(openLedger) : Effect.void))
        )
    )
    .pipe(Atom.withLabel("account:resume-deletion"));

const noResumeAtom: typeof resumeDeletionAtom = appRuntime
    .atom(Effect.succeed(false))
    .pipe(Atom.withLabel("account:no-resume"));

/** A phone that could not read its storage does not know of any deletion, so it has none to report. */
function resumeFailed(resumed: Atom.Type<typeof resumeDeletionAtom>): boolean {
    if (!AsyncResult.isFailure(resumed)) {
        return false;
    }
    const error = Cause.squash(resumed.cause);
    return !(error instanceof SecureStorageError && error.operation === "read");
}

export function Account() {
    return authClient === null ? <AccountUnavailable /> : <AccountContent client={authClient} />;
}

function AccountPage({
    caption,
    children,
    scrollRef,
    title,
}: {
    caption?: string;
    children?: ReactNode;
    scrollRef?: Ref<ScrollViewInstance>;
    title: string;
}) {
    const t = useTranslation();
    return (
        <AreaPage
            area="account"
            header={<AreaPicture art={<AccountOri />} caption={caption} title={title} />}
            scrollRef={scrollRef}
            title={t("nav.settings.account")}
        >
            {children}
        </AreaPage>
    );
}

function Explanation({ children }: { children: string }) {
    return <Text className="text-caption text-foreground px-1 pt-1.5 pb-3">{children}</Text>;
}

function AccountUnavailable() {
    const t = useTranslation();
    return (
        <AccountPage title={t("settings.account.unavailable")}>
            <Explanation>{t("settings.account.unavailableDetail")}</Explanation>
            <AccountPlan />
            <SettingsCard>
                <SyncRow />
            </SettingsCard>
        </AccountPage>
    );
}

function AccountContent({ client }: { client: AuthClient }) {
    const t = useTranslation();
    const { data: session, isPending: restoring } = useAuthClientSession();
    const { accountId } = useAuthSession();
    const exit = useAtomValue(accountExitAtom);
    const registry = use(RegistryContext);
    const reduceMotion = useReducedMotion();
    // On iOS the page starts under its clear header, so its top is a negative offset. A detail pane has no header.
    const headerHeight = use(HeaderHeightContext) ?? 0;
    const inPane = useInDetailPane();
    const underHeader = Platform.OS === "ios" && !inPane ? headerHeight : 0;
    const scroll = useRef<ScrollViewInstance>(null);

    // The session can end mid-deletion and remount this page, and a second run must not join the one under way.
    const [mayResume] = useState(exit?.step !== "running");
    const resumed = useAtomValue(mayResume ? resumeDeletionAtom : noResumeAtom);
    const [resumeSeen, setResumeSeen] = useState(false);

    let failure: AccountExitFailure | null = null;
    if (exit?.step === "failed") {
        ({ failure } = exit);
    } else if (!resumeSeen && resumeFailed(resumed)) {
        failure = "delete";
    }

    // Not for a failed resume: it can land before UIKit insets the opening page, which then rests too low.
    const failedHere = exit?.step === "failed";
    useMirror([failedHere], () => {
        if (failedHere) {
            scroll.current?.scrollTo({ animated: !reduceMotion, y: -underHeader });
        }
    });
    useOnUnmount(() => {
        if (registry.get(accountExitAtom)?.step === "failed") {
            registry.set(accountExitAtom, null);
        }
    });

    const user = exit?.step === "running" ? exit.user : (accountId !== null && session?.user) || null;
    if (user !== null) {
        const label = accountLabel(user, t);
        const email = user.email?.trim();
        return (
            <AccountPage caption={email && email !== label ? email : undefined} scrollRef={scroll} title={label}>
                <Failure failure={failure} />
                <InviteClaimed />
                <Animated.View layout={MAKE_ROOM}>
                    <AccountPlan />
                    <SettingsCard>
                        <SyncRow />
                        <InviteFriendsRow />
                    </SettingsCard>
                    <ExitRows
                        client={client}
                        onStart={() => setResumeSeen(true)}
                        recovering={resumed.waiting || AsyncResult.isInitial(resumed)}
                        user={user}
                        userId={accountId}
                    />
                </Animated.View>
            </AccountPage>
        );
    }

    if (restoring) {
        return <AccountPage title={t("settings.account.checking")} />;
    }

    return (
        <SignedOut client={client} scrollRef={scroll}>
            {/* Signing out can only fail while signed in. Past that, "still signed in" would be wrong. */}
            <Failure failure={failure === "signOut" ? null : failure} />
        </SignedOut>
    );
}

function Failure({ failure }: { failure: AccountExitFailure | null }) {
    const t = useTranslation();
    const copy = failure === null ? null : FAILURE_COPY[failure];
    const title = copy === null ? null : t(copy.title);
    const detail = copy === null ? null : t(copy.detail);
    useMirror([title, detail], () => {
        if (title !== null) {
            AccessibilityInfo.announceForAccessibility(`${title}. ${detail}`);
        }
    });
    if (title === null || detail === null) {
        return null;
    }
    return (
        <Animated.View accessibilityRole="alert" entering={FadeIn.duration(180)}>
            <SettingsCard>
                <LinkRow destructive detail={detail} icon="AlertCircle" title={title} />
            </SettingsCard>
        </Animated.View>
    );
}

function SyncRow() {
    const pages = usePageRouter();
    const t = useTranslation();
    const db = useDatabase();
    const sync = useSyncStatus(db);
    const everythingSynced = useEverythingSynced(db, sync);
    const label = syncStatusLabel({ ...sync, everythingSynced, heldByLimit: sync.heldByLimit !== null });
    return (
        <LinkRow
            // Under the title: beside it, most of these are cut off in German and French.
            detail={label.count === undefined ? t(label.key) : t(label.key, { count: label.count })}
            icon="Cloud"
            onPress={() => pages.push("/settings/sync")}
            tint="blue"
            title={t("settings.row.sync")}
        />
    );
}

interface ExitRowsProps {
    client: AuthClient;
    onStart: () => void;
    /** An earlier deletion is finishing by itself, and a second one would race it for the same record. */
    recovering: boolean;
    user: AccountUser;
    /** Null once the session has gone, while the work it started finishes. */
    userId: string | null;
}

function ExitRows({ client, onStart, recovering, user, userId }: ExitRowsProps) {
    const db = useDatabase();
    const t = useTranslation();
    const { retry: reopenLocalData } = useLocalData();
    const registry = use(RegistryContext);
    const haptics = useHaptics();
    const exit = useAtomValue(accountExitAtom);
    const busy = exit?.step === "running" ? exit.action : null;

    const start = (action: AccountLifecycleAction) => {
        onStart();
        registry.set(accountExitAtom, { action, step: "running", user });
        AccessibilityInfo.announceForAccessibility(
            t(action === "signOut" ? "settings.account.signingOut" : "settings.account.deleting")
        );
    };
    const finishing = (action: AccountLifecycleAction) => ({
        onFailure: (cause: Cause.Cause<unknown>) => {
            console.warn("[outlayr] leaving the account failed", action, Cause.pretty(cause));
            registry.set(accountExitAtom, { failure: accountExitFailure(action, cause), step: "failed" });
            haptics("error");
        },
        onSuccess: () => registry.set(accountExitAtom, null),
    });
    const runSignOut = useAtomAction(signOutCommand, finishing("signOut"), SILENT);
    const runDelete = {
        deleteAll: useAtomAction(deleteAccountCommand, finishing("deleteAll"), SILENT),
        deleteCloud: useAtomAction(deleteAccountCommand, finishing("deleteCloud"), SILENT),
    };

    const signOut = (accountId: string) => {
        start("signOut");
        runSignOut({ accountId, allowLocal: stay, client, db, navigateToLedger: openLedger });
    };
    const deleteAccount = (action: keyof typeof runDelete, accountId: string) => {
        start(action);
        resetAnalyticsIdentity();
        runDelete[action]({
            action,
            allowLocal: stay,
            db,
            navigateToLedger: openLedger,
            navigateToOnboarding: () => {
                reopenLocalData();
                router.replace("/onboarding");
            },
            userId: accountId,
        });
    };

    const ask = (question: { body: string; confirm: string; title: string }, run: (accountId: string) => void) =>
        busy !== null || userId === null
            ? undefined
            : () =>
                  Alert.alert(question.title, question.body, [
                      { style: "cancel", text: t("common.cancel") },
                      { onPress: () => run(userId), style: "destructive", text: question.confirm },
                  ]);
    const askDelete: typeof ask = (question, run) => (recovering ? undefined : ask(question, run));

    return (
        <>
            <SettingsCard>
                <LinkRow
                    destructive
                    icon="Logout01"
                    noChevron
                    onPress={ask(
                        {
                            body: t("settings.account.signOutConfirmBody"),
                            confirm: t("settings.account.signOut"),
                            title: t("settings.account.signOutConfirmTitle"),
                        },
                        signOut
                    )}
                    title={t("settings.account.signOut")}
                    value={busy === "signOut" ? t("settings.account.signingOut") : undefined}
                />
            </SettingsCard>
            <SettingsCard footer={t("settings.account.deleteFooter")}>
                <LinkRow
                    destructive
                    icon="Trash"
                    noChevron
                    onPress={askDelete(
                        {
                            body: t("settings.account.deleteConfirmBody"),
                            confirm: t("settings.account.deleteConfirm"),
                            title: t("settings.account.deleteConfirmTitle"),
                        },
                        (accountId) => deleteAccount("deleteCloud", accountId)
                    )}
                    title={t("settings.account.delete")}
                    value={busy === "deleteCloud" ? t("settings.account.deleting") : undefined}
                />
            </SettingsCard>
            <SettingsCard footer={t("settings.account.eraseDeviceFooter")}>
                <LinkRow
                    destructive
                    icon="Trash"
                    noChevron
                    onPress={askDelete(
                        {
                            body: t("settings.account.eraseDeviceConfirmBody"),
                            confirm: t("settings.account.eraseDeviceConfirm"),
                            title: t("settings.account.eraseDeviceConfirmTitle"),
                        },
                        (accountId) => deleteAccount("deleteAll", accountId)
                    )}
                    title={t("settings.account.eraseDevice")}
                    value={busy === "deleteAll" ? t("settings.account.deleting") : undefined}
                />
            </SettingsCard>
        </>
    );
}

function SignedOut({
    children,
    client,
    scrollRef,
}: {
    children: ReactNode;
    client: AuthClient;
    scrollRef: Ref<ScrollViewInstance>;
}) {
    const pages = usePageRouter();
    const t = useTranslation();
    const { busy, error, start } = useProviderSignIn(client);
    const sync = useSyncStatus(useDatabase());
    const ended = sync.enabled && sync.signedOut;
    return (
        <AccountPage
            caption={t(ended ? "settings.sync.sessionEnded" : "settings.panel.signedOutDetail")}
            scrollRef={scrollRef}
            title={t(ended ? "settings.account.signIn" : "settings.account.notSignedIn")}
        >
            {children}
            <Animated.View layout={MAKE_ROOM}>
                <Explanation>{t("settings.account.signedOutDetail")}</Explanation>
                <Text
                    accessibilityRole="header"
                    className={cn(
                        "text-caption font-sans-bold px-1 pt-1 pb-2",
                        Platform.OS === "android" ? "text-m3-primary" : "text-muted"
                    )}
                >
                    {t("settings.account.signInSection")}
                </Text>
                <ProviderSignInButtons busy={busy} emailRoute="/settings/email" start={start} />
                <View className="pt-5">
                    <InlineFailure message={error} />
                </View>
                <AccountPlan />
                <SettingsCard>
                    <LinkRow
                        detail={t("settings.panel.signInToSync")}
                        icon="Cloud"
                        onPress={() => pages.push("/settings/sync")}
                        tint="blue"
                        title={t("settings.row.sync")}
                        value={t(ended ? "settings.sync.sessionEnded" : "common.off")}
                    />
                </SettingsCard>
            </Animated.View>
        </AccountPage>
    );
}
