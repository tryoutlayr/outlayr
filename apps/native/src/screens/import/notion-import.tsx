import CheckmarkCircle02Icon from "@hugeicons-pro/core-solid-rounded/CheckmarkCircle02Icon";
import CircleIcon from "@hugeicons-pro/core-stroke-rounded/CircleIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import * as Cause from "effect/Cause";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useNavigation, useRouter } from "expo-router";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { Alert, Pressable, View } from "react-native";

import { BusyText } from "@/components/busy-text";
import { ContentSheet } from "@/components/content-sheet";
import { ImportSheet } from "@/components/import-sheet/import-sheet";
import type { ImportSheetHandle } from "@/components/import-sheet/import-sheet";
import { LinkRow } from "@/components/list/list-row";
import { MonoLabel } from "@/components/mono-label";
import { SettingsAction } from "@/components/settings/settings-action";
import { SettingsCard } from "@/components/settings/settings-card";
import { Text } from "@/components/text";
import type { ImportFlowEvent } from "@/domain/import-flow";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useOpenPaywall } from "@/hooks/use-pro-gate";
import { useProLocked } from "@/hooks/use-pro-locked";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import { notifyFailure, notifyWarning } from "@/lib/notify";
import { NotionConnectError } from "@/lib/notion-connect";
import type { NotionFailure } from "@/lib/notion-connect";
import { openWebLink } from "@/lib/web-link";
import { SILENT } from "@/state/atom-command";
import { connectNotionCommand, disconnectNotionCommand, importNotionCommand } from "@/state/notion-commands";
import type { NotionConnection } from "@/state/notion-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";

import { LogoPair } from "./components/logo-pair";
import { useImportPaths } from "./paths";
import { startFileImport, startNotionImport } from "./start-file-import";
import { useNotionConnection } from "./use-notion-connection";

const NOTION_EXPORT_HELP = "https://www.notion.com/help/export-your-content";
const COLUMN_PREVIEW = 3;

type Found = NonNullable<Extract<NotionConnection, { kind: "connected" }>["found"]>;

type Screen =
    | { kind: "checking" }
    | { kind: "connect"; notice: "revoked" | null }
    | { kind: "databases"; found: Found }
    | { kind: "failed"; reason: NotionFailure }
    | { kind: "needsPro" }
    | { kind: "signedOut" };

const FAILURE_COPY = {
    notConnected: "appImport.notion.revoked",
    proRequired: "appImport.notion.needsPro",
    rateLimited: "appImport.notion.rateLimited",
    revoked: "appImport.notion.revoked",
    signedOut: "appImport.notion.signedOutBody",
    unavailable: "appImport.notion.unavailable",
} satisfies Record<NotionFailure, TranslationKey>;

function failureReason(cause: Cause.Cause<unknown>): NotionFailure {
    const error = Cause.squash(cause);
    return error instanceof NotionConnectError ? error.reason : "unavailable";
}

function screenOf(connection: AsyncResult.AsyncResult<NotionConnection, NotionConnectError>): Screen {
    // A refresh keeps the last answer while it asks again, and that answer is what just changed.
    if (AsyncResult.isInitial(connection) || connection.waiting) {
        return { kind: "checking" };
    }
    if (AsyncResult.isFailure(connection)) {
        const reason = failureReason(connection.cause);
        if (reason === "revoked" || reason === "notConnected") {
            return { kind: "connect", notice: "revoked" };
        }
        return reason === "proRequired" ? { kind: "needsPro" } : { kind: "failed", reason };
    }
    const { value } = connection;
    if (value.kind === "signedOut") {
        return { kind: "signedOut" };
    }
    if (value.kind === "disconnected") {
        return { kind: "connect", notice: null };
    }
    return value.found === null ? { kind: "needsPro" } : { found: value.found, kind: "databases" };
}

/**
 * Asks the server for the connection when it opens, so a page that only offers Notion has no reason to. The import it
 * leads to opens over it, and takes it along once the entries land.
 */
export function NotionImport() {
    const t = useTranslation();
    const { paths } = useImportPaths();
    const { gate } = useAuthSession();
    const { connection, refresh } = useNotionConnection();
    const navigation = useNavigation();
    const fileSheet = useRef<ImportSheetHandle>(null);
    // The read that may still open its import: none once a file was picked instead or other pages were asked for.
    const latestRead = useRef(0);
    const [connecting, setConnecting] = useState(false);
    const [disconnecting, setDisconnecting] = useState(false);
    const openPaywall = useOpenPaywall();
    const proLocked = useProLocked();

    const runConnect = useAtomAction(
        connectNotionCommand,
        {
            onFailure: (cause) => notifyFailure({ title: t(FAILURE_COPY[failureReason(cause)]) }),
            onSettled: () => {
                setConnecting(false);
                refresh();
            },
        },
        SILENT
    );
    const runDisconnect = useAtomAction(
        disconnectNotionCommand,
        {
            onFailure: (cause) => notifyFailure({ title: t(FAILURE_COPY[failureReason(cause)]) }),
            onSettled: () => setDisconnecting(false),
            onSuccess: refresh,
        },
        SILENT
    );

    const connect = () => {
        if (proLocked) {
            openPaywall("import");
            return;
        }
        latestRead.current += 1;
        setConnecting(true);
        runConnect(paths.notion);
    };

    const upload = () => {
        latestRead.current += 1;
        startFileImport("notion");
        fileSheet.current?.present();
    };

    const importFound = (event: ImportFlowEvent, truncated: boolean, read: number) => {
        if (read !== latestRead.current || !navigation.isFocused()) {
            return;
        }
        if (truncated) {
            notifyWarning({ title: t("appImport.notion.truncated") });
        }
        startNotionImport(event);
        fileSheet.current?.present();
    };

    const confirmDisconnect = () =>
        Alert.alert(t("appImport.notion.confirmTitle"), t("appImport.notion.confirmBody"), [
            { style: "cancel", text: t("appImport.notion.keep") },
            {
                onPress: () => {
                    setDisconnecting(true);
                    runDisconnect(undefined);
                },
                style: "destructive",
                text: t("appImport.notion.disconnectAction"),
            },
        ]);

    const more = (
        <SettingsCard title={t("appImport.notion.more")}>
            <LinkRow onPress={upload} title={t("appImport.notion.uploadShort")} />
            <LinkRow onPress={connect} title={t("appImport.notion.changePages")} />
            <LinkRow
                destructive
                noChevron
                onPress={disconnecting ? undefined : confirmDisconnect}
                title={t(disconnecting ? "appImport.notion.disconnecting" : "appImport.notion.disconnect")}
            />
        </SettingsCard>
    );
    const exported = (
        <SettingsCard title={t("appImport.notion.exportSection")}>
            <LinkRow
                detail={t("appImport.notion.uploadDetail")}
                onPress={upload}
                title={t("appImport.notion.upload")}
                value={t("appImport.notion.free")}
            />
            <LinkRow
                external
                onPress={() => openWebLink(NOTION_EXPORT_HELP)}
                title={t("appImport.notion.howToExport")}
            />
        </SettingsCard>
    );

    // Beside the states and not inside them: one can change under an import that is open.
    return (
        <>
            {gate === "unconfigured" ? (
                // A build with no server has nothing to connect to, only files.
                <NotionFrame>{exported}</NotionFrame>
            ) : (
                <ConnectionBody
                    connecting={connecting}
                    exported={exported}
                    more={more}
                    onConnect={connect}
                    onImport={importFound}
                    onRead={() => {
                        latestRead.current += 1;
                        return latestRead.current;
                    }}
                    onRefresh={refresh}
                    screen={screenOf(connection)}
                />
            )}
            <ImportSheet overSheet ref={fileSheet} />
        </>
    );
}

interface ConnectionBodyProps {
    connecting: boolean;
    exported: ReactNode;
    more: ReactNode;
    onConnect: () => void;
    onImport: (event: ImportFlowEvent, truncated: boolean, read: number) => void;
    /** Names the read that starts now, for `onImport`. */
    onRead: () => number;
    onRefresh: () => void;
    screen: Screen;
}

function ConnectionBody({
    connecting,
    exported,
    more,
    onConnect,
    onImport,
    onRead,
    onRefresh,
    screen,
}: ConnectionBodyProps) {
    const t = useTranslation();
    const colors = useColors();
    const router = useRouter();
    const { onboarding } = useImportPaths();
    const openPaywall = useOpenPaywall();
    const proLocked = useProLocked();

    switch (screen.kind) {
        case "checking": {
            return (
                <NotionFrame>
                    <View className="items-center pb-6">
                        <BusyText className="text-subtitle font-sans-medium" color={colors.muted}>
                            {t("appImport.notion.checking")}
                        </BusyText>
                    </View>
                </NotionFrame>
            );
        }
        case "signedOut":
        case "connect": {
            return (
                <NotionFrame>
                    <View className="gap-1.5 px-1">
                        {proLocked ? <MonoLabel className="text-tint">{t("appImport.notion.pro")}</MonoLabel> : null}
                        <Text className="text-subtitle text-foreground">{t(connectCopy(screen))}</Text>
                    </View>
                    {screen.kind === "connect" ? (
                        <SettingsAction
                            busy={connecting}
                            busyLabel={t("appImport.notion.checking")}
                            disabled={connecting}
                            label={t("appImport.notion.connectAction")}
                            onPress={onConnect}
                        />
                    ) : null}
                    {/* The first run has its own sign-in step, and cannot reach the ledger's account page. */}
                    {screen.kind === "signedOut" && !onboarding ? (
                        <PlainAction
                            label={t("appImport.notion.signInAction")}
                            onPress={() => router.replace("/settings/account")}
                        />
                    ) : null}
                    {exported}
                </NotionFrame>
            );
        }
        case "needsPro":
        case "failed": {
            return (
                <NotionFrame>
                    <Text className="text-subtitle text-foreground px-1">
                        {t(FAILURE_COPY[screen.kind === "needsPro" ? "proRequired" : screen.reason])}
                    </Text>
                    {screen.kind === "needsPro" ? (
                        <PlainAction label={t("pro.action.see")} onPress={() => openPaywall("import")} />
                    ) : (
                        <PlainAction label={t("common.retry")} onPress={onRefresh} />
                    )}
                    {more}
                </NotionFrame>
            );
        }
        case "databases": {
            return (
                <Databases
                    connecting={connecting}
                    found={screen.found}
                    more={more}
                    onChangePages={onConnect}
                    onImport={onImport}
                    onRead={onRead}
                />
            );
        }
        default: {
            return null;
        }
    }
}

/** A step with no wait of its own. */
function PlainAction({ label, onPress }: { label: string; onPress: () => void }) {
    return <SettingsAction busy={false} busyLabel={label} disabled={false} label={label} onPress={onPress} />;
}

function NotionFrame({ children, footer }: { children: ReactNode; footer?: ReactNode }) {
    const t = useTranslation();
    return (
        <ContentSheet closePlacement="left" footer={footer} title={t("appImport.sources.notion")}>
            <LogoPair source="notion" />
            {children}
        </ContentSheet>
    );
}

function connectCopy(screen: Extract<Screen, { kind: "connect" | "signedOut" }>): TranslationKey {
    if (screen.kind === "signedOut") {
        return "appImport.notion.signedOutBody";
    }
    return screen.notice === "revoked" ? "appImport.notion.revoked" : "appImport.notion.connectBody";
}

interface DatabasesProps {
    connecting: boolean;
    found: Found;
    more: ReactNode;
    onChangePages: () => void;
    onImport: (event: ImportFlowEvent, truncated: boolean, read: number) => void;
    /** Names the read that starts now, for `onImport`. */
    onRead: () => number;
}

function Databases({ connecting, found, more, onChangePages, onImport, onRead }: DatabasesProps) {
    const t = useTranslation();
    const [picked, setPicked] = useState<ReadonlySet<string> | null>(null);
    const [importing, setImporting] = useState(false);
    const read = useRef(0);
    const [problem, setProblem] = useState<TranslationKey | null>(null);
    const ledgers = found.sources.filter((source) => source.ledger);
    const chosen = picked ?? new Set(ledgers.map((source) => source.id));
    const ids = ledgers.filter((source) => chosen.has(source.id)).map((source) => source.id);

    const runImport = useAtomAction(
        importNotionCommand,
        {
            onFailure: (cause) => setProblem(FAILURE_COPY[failureReason(cause)]),
            onSettled: () => setImporting(false),
            onSuccess: ({ chosen: file, truncated }) => {
                if (file === null || "error" in file) {
                    setProblem("appImport.notion.noLedger");
                    return;
                }
                onImport(file.event, truncated, read.current);
            },
        },
        SILENT
    );

    const toggle = (id: string) => {
        const next = new Set(chosen);
        if (!next.delete(id)) {
            next.add(id);
        }
        setPicked(next);
    };

    const startImport = () => {
        setProblem(null);
        setImporting(true);
        read.current = onRead();
        runImport({ ids, name: found.workspaceName ?? t("appImport.sources.notion") });
    };

    const empty = found.sources.length === 0;
    const footer = empty ? undefined : (
        <>
            {problem ? <Text className="text-danger text-subtitle">{t(problem)}</Text> : null}
            <SettingsAction
                busy={importing}
                busyLabel={t("appImport.notion.reading")}
                disabled={importing || ids.length === 0}
                label={t("appImport.notion.import")}
                onPress={startImport}
            />
        </>
    );

    return (
        <NotionFrame footer={footer}>
            <Text className="text-subtitle text-muted text-center">
                {found.workspaceName === null
                    ? t("appImport.notion.connected")
                    : t("appImport.notion.connectedTo", { workspace: found.workspaceName })}
            </Text>
            {empty ? (
                <>
                    <View className="gap-1.5 px-1">
                        <Text className="text-body font-sans-semibold text-foreground">
                            {t("appImport.notion.nothingShared")}
                        </Text>
                        <Text className="text-subtitle text-foreground">{t("appImport.notion.nothingSharedBody")}</Text>
                    </View>
                    <SettingsAction
                        busy={connecting}
                        busyLabel={t("appImport.notion.checking")}
                        disabled={connecting}
                        label={t("appImport.notion.choosePages")}
                        onPress={onChangePages}
                    />
                </>
            ) : (
                <SettingsCard
                    accessory={
                        <MonoLabel>
                            {t("appImport.notion.picked", { picked: ids.length, total: found.sources.length })}
                        </MonoLabel>
                    }
                    footerLink={{ label: t("appImport.notion.shareMore"), onPress: onChangePages }}
                    title={t("appImport.notion.databases")}
                >
                    {found.sources.map((source) => (
                        <DatabaseRow
                            columns={source.columns}
                            key={source.id}
                            ledger={source.ledger}
                            onToggle={() => toggle(source.id)}
                            selected={source.ledger && chosen.has(source.id)}
                            title={source.title}
                        />
                    ))}
                </SettingsCard>
            )}
            {more}
        </NotionFrame>
    );
}

interface DatabaseRowProps {
    columns: readonly string[];
    ledger: boolean;
    onToggle: () => void;
    selected: boolean;
    title: string;
}

function DatabaseRow({ columns, ledger, onToggle, selected, title }: DatabaseRowProps) {
    const t = useTranslation();
    const colors = useColors();
    const lines = useAccessibilityTextSize() ? undefined : 1;
    const detail = ledger ? columns.slice(0, COLUMN_PREVIEW).join(" · ") : t("appImport.notion.noLedgerColumns");
    return (
        <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: selected, disabled: !ledger }}
            className="border-border min-h-15 flex-row items-center gap-3 border-t py-2.5 active:opacity-60"
            disabled={!ledger}
            onPress={onToggle}
            style={ledger ? undefined : { opacity: 0.45 }}
        >
            <HugeiconsIcon
                color={selected ? colors.tint : colors.subtle}
                icon={selected ? CheckmarkCircle02Icon : CircleIcon}
                size={22}
            />
            <View className="flex-1 gap-0.5">
                <Text className="text-body font-sans-medium text-foreground" numberOfLines={lines}>
                    {title}
                </Text>
                <MonoLabel numberOfLines={lines}>{detail}</MonoLabel>
            </View>
        </Pressable>
    );
}
