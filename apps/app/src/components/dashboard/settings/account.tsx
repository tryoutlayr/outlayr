import { wall } from "@outlayr/money/ledger-zone";
import { LANGUAGES } from "@outlayr/shared/i18n";
import { useMirror } from "@outlayr/shared/lifecycle";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Dialog } from "panelui-web/dialog";
import { useId, useRef, useState } from "react";
import type { ComponentProps, FormEvent, ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";
import { Skeleton } from "skullet/react";
import { toast } from "sonner";

import { signOut } from "@/components/dashboard/shell/account-menu";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { FormError } from "@/components/ui/form-error";
import { Input } from "@/components/ui/input";
import { LoadError } from "@/components/ui/load-error";
import { AuthFailure } from "@/lib/account";
import { convexDeletionSteps, deletionProvider, runDeletion, storedDeletion } from "@/lib/account-deletion";
import { accountsQuery, limitsQuery, planQuery, sessionsQuery, useProfile } from "@/lib/account-state";
import { authClient } from "@/lib/auth-client";
import { convexClient } from "@/lib/convex";
import { sessionDevice } from "@/lib/session-device";
import { settleJob } from "@/lib/settle";

import { accountFailure } from "./account-failure";
import type { AccountFailure, AccountLimit } from "./account-failure";
import { SettingsDialogContent } from "./dialog-content";
import { SettingsConfirmDialog, SettingsDialogFooter } from "./dialog-footer";
import { useDirtyGuard } from "./draft-guard";
import { SectionHead, SettingRow, SettingsSection } from "./parts";
import { SETTING_FIELD_IDS } from "./registry";

const SAMPLE_SESSIONS = [{ id: "sample", updatedAt: 0, userAgent: null }];
const LINK_RETURN = "/settings/account";
const MIN_PASSWORD = 8;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const DANGER_TEXT =
    "text-destructive hover:text-destructive h-auto px-0 text-app-label font-medium hover:bg-transparent hover:underline";

interface AuthError {
    code?: string | undefined;
    message?: string | undefined;
    status?: number | undefined;
}

type AuthResult = Promise<{ error: AuthError | null }>;

async function succeed(call: AuthResult) {
    const { error } = await call;
    if (error) {
        throw new AuthFailure({ code: error.code, message: error.message, status: error.status });
    }
}

function useDateText() {
    const { locale } = useLocale();
    const { date } = LANGUAGES[locale];
    const { ledger } = useDashboard();
    const format = new Intl.DateTimeFormat(date === "en-GB" ? "en-US" : date, {
        day: "numeric",
        month: "short",
        timeZone: "UTC",
        year: "numeric",
    });
    return (value: Date | string | number) => {
        const instant = new Date(value).getTime();
        return format.format(wall(instant, ledger.offsetAt(instant)));
    };
}

function FormField({
    description,
    error,
    label,
    ...input
}: Omit<ComponentProps<typeof Input>, "children"> & {
    description?: ReactNode;
    error?: ReactNode;
    label: ReactNode;
}) {
    const id = useId();
    return (
        <Field className="min-w-0 gap-1.5" data-invalid={Boolean(error) || undefined}>
            <FieldLabel htmlFor={id}>{label}</FieldLabel>
            <Input
                aria-describedby={error ? `${id}-error` : undefined}
                aria-invalid={error ? true : undefined}
                id={id}
                {...input}
            />
            {description && !error ? (
                <FieldDescription className="text-app-label leading-[1.45]">{description}</FieldDescription>
            ) : null}
            {error ? (
                <FieldError className="text-app-label" id={`${id}-error`}>
                    {error}
                </FieldError>
            ) : null}
        </Field>
    );
}

function FormBody({
    children,
    description,
    field,
    limit,
    name,
    onSubmit,
    pending,
    submit,
    title,
    validate,
}: {
    children: (error: ReactNode, errorField: string | null) => ReactNode;
    description?: ReactNode;
    field?: string;
    limit?: AccountLimit;
    name?: string;
    onSubmit: (data: FormData) => Promise<void>;
    pending: ReactNode;
    submit: ReactNode;
    title: ReactNode;
    validate?: (data: FormData) => { field: string; message: ReactNode } | null;
}) {
    const { account } = useIntlayer("dashboard-settings");
    const signIn = useIntlayer("sign-in");
    const { form: formCopy } = useIntlayer("dashboard-shell").loadError;
    const formId = useId();
    const form = useRef<HTMLFormElement>(null);
    const [busy, setBusy] = useState(false);
    const [dirty, setDirty] = useState(false);
    const [failure, setFailure] = useState<AccountFailure | null>(null);
    const [fieldFailure, setFieldFailure] = useState<{ field: string; message: ReactNode } | null>(null);
    useDirtyGuard({ dirty, field, name });
    const handle = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const invalid = validate?.(data) ?? null;
        if (invalid !== null) {
            setFieldFailure(invalid);
            setFailure(null);
            return;
        }
        setFieldFailure(null);
        setBusy(true);
        setFailure(null);
        return settleJob(() => onSubmit(new FormData(event.currentTarget)), {
            done: () => setBusy(false),
            failed: (cause) => setFailure(accountFailure(cause, limit)),
        });
    };
    const inline = {
        codeLimited: account.codeLimited,
        sendLimited: account.sendLimited,
        wrongCode: signIn.failures.code,
    };
    const saveFailed = failure === "save";
    const serverMessage = fieldFailure === null && failure !== null && !saveFailed ? inline[failure] : null;
    const message = fieldFailure?.message ?? serverMessage;
    const errorField = fieldFailure?.field ?? null;
    // After the render, so the field already says why it is invalid when a screen reader lands on it.
    useMirror([fieldFailure, failure], ([shown]) => {
        if (shown !== null && shown.field !== undefined) {
            form.current?.querySelector<HTMLElement>(`[name="${shown.field}"]`)?.focus();
            return undefined;
        }
        if (failure !== null && failure !== "save") {
            form.current?.querySelector<HTMLElement>("[aria-invalid='true']")?.focus();
        }
        return undefined;
    });
    let submitLabel = submit;
    if (busy) {
        submitLabel = pending;
    } else if (saveFailed) {
        submitLabel = formCopy.tryAgain;
    }
    return (
        <>
            <Dialog.Header>
                <Dialog.Title>{title}</Dialog.Title>
                {description ? <Dialog.Description>{description}</Dialog.Description> : null}
            </Dialog.Header>
            <Dialog.Body>
                <form
                    className="flex flex-col gap-3"
                    id={formId}
                    noValidate
                    onChange={() => setDirty(true)}
                    onSubmit={handle}
                    ref={form}
                >
                    {children(message, errorField)}
                </form>
            </Dialog.Body>
            <SettingsDialogFooter className="max-sm:flex-wrap">
                {saveFailed ? <FormError className="mr-auto">{formCopy.saveFailed}</FormError> : null}
                <Dialog.Close render={<Button disabled={busy} variant="ghost" />}>{account.cancel}</Dialog.Close>
                <Button variant="default" aria-busy={busy} disabled={busy} form={formId} type="submit">
                    {submitLabel}
                </Button>
            </SettingsDialogFooter>
        </>
    );
}

function FormShell({ children, onClose, open }: { children: ReactNode; onClose: () => void; open: boolean }) {
    return (
        <Dialog onOpenChange={(next) => next || onClose()} open={open}>
            <SettingsDialogContent>{children}</SettingsDialogContent>
        </Dialog>
    );
}

const text = (data: FormData, key: string) => String(data.get(key) ?? "").trim();

function NameBody({ name, onClose }: { name: string; onClose: () => void }) {
    const { account } = useIntlayer("dashboard-settings");
    return (
        <FormBody
            field={SETTING_FIELD_IDS.accountName}
            name={account.name.value}
            onSubmit={async (data) => {
                await succeed(authClient.updateUser({ name: text(data, "name") }));
                onClose();
            }}
            pending={account.saving}
            submit={account.save}
            title={account.nameTitle}
            validate={(data) => (text(data, "name") === "" ? { field: "name", message: account.nameRequired } : null)}
        >
            {(error) => (
                <FormField
                    autoComplete="name"
                    autoFocus
                    defaultValue={name}
                    error={error}
                    label={account.name}
                    name="name"
                />
            )}
        </FormBody>
    );
}

function EmailBody({ onChanged, onClose }: { onChanged?: () => void; onClose: () => void }) {
    const { account } = useIntlayer("dashboard-settings");
    const signIn = useIntlayer("sign-in");
    const [newEmail, setNewEmail] = useState<string | null>(null);
    if (newEmail === null) {
        return (
            <FormBody
                field={SETTING_FIELD_IDS.accountEmail}
                limit="send"
                name={account.email.value}
                onSubmit={async (data) => {
                    const address = text(data, "email");
                    await succeed(authClient.emailOtp.requestEmailChange({ newEmail: address }));
                    setNewEmail(address);
                }}
                pending={account.sending}
                submit={account.sendCode}
                title={account.emailTitle}
                validate={(data) =>
                    EMAIL_PATTERN.test(text(data, "email")) ? null : { field: "email", message: signIn.failures.email }
                }
            >
                {(error) => (
                    <FormField
                        autoComplete="email"
                        autoFocus
                        error={error}
                        label={account.newEmail}
                        name="email"
                        type="email"
                    />
                )}
            </FormBody>
        );
    }
    return (
        <FormBody
            description={account.codeSent}
            field={SETTING_FIELD_IDS.accountEmail}
            key={newEmail}
            limit="code"
            name={account.email.value}
            onSubmit={async (data) => {
                await succeed(authClient.emailOtp.changeEmail({ newEmail, otp: text(data, "code") }));
                authClient.$store.notify("$sessionSignal");
                onChanged?.();
                onClose();
            }}
            pending={account.confirming}
            submit={account.confirm}
            title={account.emailTitle}
            validate={(data) => (text(data, "code") === "" ? { field: "code", message: signIn.failures.code } : null)}
        >
            {(error) => (
                <FormField
                    autoComplete="one-time-code"
                    autoFocus
                    error={error}
                    inputMode="numeric"
                    label={account.code}
                    name="code"
                />
            )}
        </FormBody>
    );
}

function ChangePasswordBody({ onClose }: { onClose: () => void }) {
    const { account } = useIntlayer("dashboard-settings");
    return (
        <FormBody
            field={SETTING_FIELD_IDS.accountMethods}
            name={account.methods.value}
            onSubmit={async (data) => {
                await succeed(
                    authClient.changePassword({
                        currentPassword: String(data.get("current")),
                        newPassword: String(data.get("next")),
                    })
                );
                onClose();
            }}
            pending={account.saving}
            submit={account.save}
            title={account.passwordTitle}
            validate={(data) => {
                if (text(data, "current") === "") {
                    return { field: "current", message: account.currentRequired };
                }
                if (String(data.get("next") ?? "").length < MIN_PASSWORD) {
                    return {
                        field: "next",
                        message: account.passwordMin({ min: String(MIN_PASSWORD) }),
                    };
                }
                return null;
            }}
        >
            {(error, errorField) => (
                <>
                    <FormField
                        autoComplete="current-password"
                        autoFocus
                        error={errorField === "current" ? error : undefined}
                        label={account.currentPassword}
                        name="current"
                        type="password"
                    />
                    <FormField
                        autoComplete="new-password"
                        error={errorField === "next" ? error : undefined}
                        label={account.newPassword}
                        name="next"
                        type="password"
                    />
                </>
            )}
        </FormBody>
    );
}

function AddPasswordBody({ email }: { email: string }) {
    const { account } = useIntlayer("dashboard-settings");
    const signIn = useIntlayer("sign-in");
    const [sent, setSent] = useState(false);
    if (!sent) {
        return (
            <FormBody
                description={account.addPasswordBody}
                field={SETTING_FIELD_IDS.accountMethods}
                limit="send"
                name={account.methods.value}
                onSubmit={async () => {
                    await succeed(authClient.emailOtp.requestPasswordReset({ email }));
                    setSent(true);
                }}
                pending={account.sending}
                submit={account.sendCode}
                title={account.addPasswordTitle}
            >
                {(error) => (
                    <>
                        <p className="text-app-body">{email}</p>
                        {error ? <FormError>{error}</FormError> : null}
                    </>
                )}
            </FormBody>
        );
    }
    return (
        <FormBody
            description={account.addPasswordBody}
            field={SETTING_FIELD_IDS.accountMethods}
            key="code"
            limit="code"
            name={account.methods.value}
            onSubmit={async (data) => {
                await succeed(
                    authClient.emailOtp.resetPassword({
                        email,
                        otp: text(data, "code"),
                        password: String(data.get("next")),
                    })
                );
                await signOut();
            }}
            pending={account.saving}
            submit={account.save}
            title={account.setPasswordTitle}
            validate={(data) => {
                if (text(data, "code") === "") {
                    return { field: "code", message: signIn.failures.code };
                }
                if (String(data.get("next") ?? "").length < MIN_PASSWORD) {
                    return {
                        field: "next",
                        message: account.passwordMin({ min: String(MIN_PASSWORD) }),
                    };
                }
                return null;
            }}
        >
            {(error, errorField) => (
                <>
                    <FormField
                        autoComplete="one-time-code"
                        autoFocus
                        error={errorField === "next" ? undefined : error}
                        inputMode="numeric"
                        label={account.code}
                        name="code"
                    />
                    <FormField
                        autoComplete="new-password"
                        error={errorField === "next" ? error : undefined}
                        label={account.newPassword}
                        name="next"
                        type="password"
                    />
                </>
            )}
        </FormBody>
    );
}

export function EmailDialog({
    onChanged,
    onClose,
    open,
}: {
    onChanged?: () => void;
    onClose: () => void;
    open: boolean;
}) {
    return (
        <FormShell onClose={onClose} open={open}>
            <EmailBody onChanged={onChanged} onClose={onClose} />
        </FormShell>
    );
}

type OpenDialog = "addPassword" | "email" | "name" | "password" | null;

export function Tile({ children }: { children: ReactNode }) {
    return (
        <span className="bg-app-fill text-app-muted rounded-app-sm flex size-8 shrink-0 items-center justify-center">
            {children}
        </span>
    );
}

function Profile({ onOpen }: { onOpen: (dialog: OpenDialog) => void }) {
    const { account } = useIntlayer("dashboard-settings");
    const user = useProfile();
    const limitsResult = useQuery(limitsQuery);
    const { data: limits } = limitsResult;
    const dateText = useDateText();
    const plan = useQuery(planQuery);
    const tier = limits?.pro ? account.pro : account.free;
    const tierKnown = Boolean(limits) && !(limits?.pro && plan.isPending);
    const renews = plan.data?.expiresAtMs && plan.data.state === "renews" ? dateText(plan.data.expiresAtMs) : null;
    const named = user?.name.trim() ? user.name : null;
    return (
        <SettingsSection title={account.profile}>
            <Skeleton loading={user === undefined}>
                <SettingRow
                    field={SETTING_FIELD_IDS.accountName}
                    label={named || <span className="text-app-muted">{account.addName}</span>}
                >
                    <Button data-setting-control="" onClick={() => onOpen("name")} size="sm" variant="outline">
                        {account.edit}
                    </Button>
                </SettingRow>
                <SettingRow
                    field={SETTING_FIELD_IDS.accountEmail}
                    hint={
                        <span className="block">
                            <span className="ph-no-capture break-all">{user?.email}</span>
                            {user === undefined ? null : (
                                <span className={user.emailVerified ? "" : "text-app-warn"}>
                                    {" · "}
                                    {user.emailVerified ? account.verified : account.unverified}
                                </span>
                            )}
                        </span>
                    }
                    label={account.email}
                >
                    <Button data-setting-control="" onClick={() => onOpen("email")} size="sm" variant="outline">
                        {account.change}
                    </Button>
                </SettingRow>
            </Skeleton>
            {limitsResult.isError && limits === undefined ? (
                <LoadError
                    error={limitsResult.error}
                    kind="panel"
                    onRetry={() => limitsResult.refetch()}
                    retrying={limitsResult.isFetching}
                    title={account.loadFailed}
                />
            ) : (
                <Skeleton loading={!tierKnown}>
                    <SettingRow hint={renews ?? tier} label={account.plan}>
                        <Button
                            data-setting-control=""
                            nativeButton={false}
                            render={<Link to="/settings/plan" />}
                            size="sm"
                            variant="outline"
                        >
                            {account.manage}
                        </Button>
                    </SettingRow>
                </Skeleton>
            )}
        </SettingsSection>
    );
}

function ProviderRow({
    label,
    linked,
    lastMethod,
    provider,
}: {
    label: string;
    lastMethod: boolean;
    linked: { id: string; linkedAt: number } | undefined;
    provider: "apple" | "google";
}) {
    const { account } = useIntlayer("dashboard-settings");
    const client = useQueryClient();
    const dateText = useDateText();
    const [unlinking, setUnlinking] = useState(false);
    const hint = linked
        ? `${account.linkedOnDate({ date: dateText(linked.linkedAt) }).value}${lastMethod ? ` · ${account.onlyMethod.value}` : ""}`
        : account.notLinked.value;
    return (
        <SettingRow hint={hint} label={label}>
            {linked ? (
                <>
                    <Button
                        data-setting-control=""
                        disabled={lastMethod}
                        onClick={() => setUnlinking(true)}
                        size="sm"
                        variant="outline"
                    >
                        {account.unlink}
                    </Button>
                    <SettingsConfirmDialog
                        action={account.unlink}
                        body={account.unlinkBody}
                        cancel={account.cancel}
                        onAction={() =>
                            succeed(authClient.unlinkAccount({ accountId: linked.id }))
                                .then(() => client.invalidateQueries({ queryKey: accountsQuery.queryKey }))
                                .catch(() => {
                                    toast.error(account.failed.value);
                                    throw new Error("unlink failed");
                                })
                        }
                        onOpenChange={setUnlinking}
                        open={unlinking}
                        title={account.unlinkTitle}
                        tone="destructive"
                    />
                </>
            ) : (
                <Button
                    data-setting-control=""
                    onClick={() => {
                        void succeed(authClient.linkSocial({ callbackURL: LINK_RETURN, provider })).catch(() => {
                            toast.error(account.failed.value);
                        });
                    }}
                    size="sm"
                    variant="outline"
                >
                    {account.link}
                </Button>
            )}
        </SettingRow>
    );
}

function Methods({ onOpen }: { onOpen: (dialog: OpenDialog) => void }) {
    const { account } = useIntlayer("dashboard-settings");
    const methods = useQuery(accountsQuery);
    const { data } = methods;
    const accounts = data ?? [];
    const linked = (provider: string) => accounts.find((item) => item.providerId === provider);
    const signIns = accounts.filter((item) => item.providerId !== "notion");
    const password = linked("credential");
    const dateText = useDateText();
    return (
        <SettingsSection field={SETTING_FIELD_IDS.accountMethods} title={account.methods}>
            {methods.isError && data === undefined ? (
                <LoadError
                    error={methods.error}
                    kind="panel"
                    onRetry={() => methods.refetch()}
                    retrying={methods.isFetching}
                    title={account.loadFailed}
                />
            ) : (
                <Skeleton loading={data === undefined}>
                    <ProviderRow
                        label="Apple"
                        lastMethod={signIns.length === 1}
                        linked={linked("apple")}
                        provider="apple"
                    />
                    <ProviderRow
                        label="Google"
                        lastMethod={signIns.length === 1}
                        linked={linked("google")}
                        provider="google"
                    />
                    <SettingRow
                        hint={
                            password
                                ? `${account.passwordSet.value} ${dateText(password.linkedAt)}`
                                : account.passwordNone.value
                        }
                        label={account.password}
                    >
                        <Button
                            data-setting-control=""
                            onClick={() => onOpen(password ? "password" : "addPassword")}
                            size="sm"
                            variant="outline"
                        >
                            {password ? account.change : account.add}
                        </Button>
                    </SettingRow>
                </Skeleton>
            )}
        </SettingsSection>
    );
}

function deviceLabel(userAgent: string | null | undefined, copy: { app: string; on: string; unknownDevice: string }) {
    const { browser, system } = sessionDevice(userAgent ?? "");
    if (browser && system) {
        return `${browser} · ${system}`;
    }
    if (system) {
        return `${copy.app}, ${system}`;
    }
    return copy.unknownDevice;
}

async function revokeSession(id: string) {
    const listed = await authClient.listSessions();
    const token = listed.data?.find((item) => item.id === id)?.token;
    return token === undefined ? listed : authClient.revokeSession({ token });
}

function Sessions() {
    const { account } = useIntlayer("dashboard-settings");
    const current = useProfile()?.sessionId;
    const sessionsResult = useQuery(sessionsQuery);
    const { data } = sessionsResult;
    const client = useQueryClient();
    const dateText = useDateText();
    const loading = data === undefined || current === undefined;
    const sessions = data ?? SAMPLE_SESSIONS;
    const others = loading ? [] : sessions.filter((item) => item.id !== current);
    const ordered = [...sessions].sort((left, right) => {
        if (left.id === current) {
            return -1;
        }
        if (right.id === current) {
            return 1;
        }
        return right.updatedAt - left.updatedAt;
    });
    const [confirmingOthers, setConfirmingOthers] = useState(false);
    const revoked = (call: AuthResult) =>
        succeed(call)
            .then(() => client.invalidateQueries({ queryKey: sessionsQuery.queryKey }))
            .catch(() => {
                toast.error(account.failed.value);
                throw new Error("session revoke failed");
            });
    const copy = {
        app: account.app.value,
        on: account.on.value,
        unknownDevice: account.unknownDevice.value,
    };
    return (
        <>
            <SettingsSection
                action={
                    others.length > 0 ? (
                        <Button
                            className="text-app-muted hover:text-app-ink h-auto px-0 hover:bg-transparent"
                            data-setting-control=""
                            onClick={() => setConfirmingOthers(true)}
                            size="sm"
                            variant="ghost"
                        >
                            {account.signOutOthers}
                        </Button>
                    ) : undefined
                }
                field={SETTING_FIELD_IDS.accountSessions}
                title={account.sessions}
            >
                {sessionsResult.isError && data === undefined ? (
                    <LoadError
                        error={sessionsResult.error}
                        kind="panel"
                        onRetry={() => sessionsResult.refetch()}
                        retrying={sessionsResult.isFetching}
                        title={account.loadFailed}
                    />
                ) : (
                    <Skeleton loading={loading}>
                        {ordered.map((item) => {
                            const isCurrent = loading || item.id === current;
                            const label = deviceLabel(item.userAgent, copy);
                            const lastActive = dateText(item.updatedAt);
                            return (
                                <SettingRow
                                    hint={`${account.lastActive.value} ${lastActive}`}
                                    key={item.id}
                                    label={label}
                                >
                                    {isCurrent ? (
                                        <span className="text-app-muted text-app-label">{account.thisBrowser}</span>
                                    ) : (
                                        <Button
                                            aria-label={
                                                account.signOutSession({ date: lastActive, device: label }).value
                                            }
                                            className="text-app-muted hover:text-app-ink h-auto px-0 hover:bg-transparent"
                                            data-setting-control=""
                                            onClick={() => {
                                                void revoked(revokeSession(item.id)).catch(() => undefined);
                                            }}
                                            size="sm"
                                            variant="ghost"
                                        >
                                            {account.signOut}
                                        </Button>
                                    )}
                                </SettingRow>
                            );
                        })}
                    </Skeleton>
                )}
            </SettingsSection>
            <SettingsConfirmDialog
                action={account.signOut}
                body={account.signOutOthersBody}
                cancel={account.cancel}
                onAction={() => revoked(authClient.revokeOtherSessions())}
                onOpenChange={setConfirmingOthers}
                open={confirmingOthers}
                title={account.signOutOthersTitle}
                tone="destructive"
            />
        </>
    );
}

async function revokeApple(resumeSecret: string) {
    const { error } = await authClient.$fetch("/apple/revoke", { body: { resumeSecret }, method: "POST" });
    if (error) {
        throw new Error("Apple revocation failed");
    }
}

function DeleteCard() {
    const { account } = useIntlayer("dashboard-settings");
    const { data: accounts } = useQuery(accountsQuery);
    const userId = useProfile()?.id;
    const [confirming, setConfirming] = useState(false);
    const [failed, setFailed] = useState(false);
    const resumable = userId !== undefined && storedDeletion(userId) !== null;
    const remove = async () => {
        if (userId === undefined) {
            return;
        }
        const provider = deletionProvider((accounts ?? []).map((item) => item.providerId));
        try {
            await runDeletion(provider, userId, convexDeletionSteps(convexClient(), revokeApple));
            await signOut();
        } catch {
            setFailed(true);
            setConfirming(false);
            toast.error(account.deleteFailed.value);
        }
    };
    return (
        <SettingsSection field={SETTING_FIELD_IDS.accountDelete} title={account.deleteAccount}>
            <SettingRow
                hint={
                    <>
                        <span className="block">{resumable ? account.deleteResume : account.deleteHint}</span>
                        {failed ? (
                            <span className="text-destructive mt-1 block" role="alert">
                                {account.deleteFailed}
                            </span>
                        ) : null}
                    </>
                }
                label={account.deleteAccount}
            >
                <Button
                    className={DANGER_TEXT}
                    data-setting-control=""
                    disabled={accounts === undefined}
                    onClick={() => setConfirming(true)}
                    variant="ghost"
                >
                    {resumable ? account.deleteFinish : account.deleteTitle}
                </Button>
            </SettingRow>
            <SettingsConfirmDialog
                action={resumable ? account.deleteFinish : account.deleteAccount}
                body={account.deleteConfirmBody}
                bodyClassName="text-app-body"
                cancel={account.cancel}
                onAction={remove}
                onOpenChange={setConfirming}
                open={confirming}
                title={resumable ? account.deleteResume : account.deleteConfirmTitle}
                tone="destructive"
            />
        </SettingsSection>
    );
}

export function Account() {
    const { sections } = useIntlayer("dashboard-settings");
    const profile = useProfile();
    const [open, setOpen] = useState<OpenDialog>(null);
    const close = () => setOpen(null);
    const client = useQueryClient();
    const closeRefreshing = () => {
        close();
        client.invalidateQueries({ queryKey: accountsQuery.queryKey });
    };
    return (
        <>
            <div className="flex min-w-0 flex-col gap-6 pb-8 max-sm:gap-5">
                <SectionHead title={sections.account} />
                <div className="grid min-w-0 gap-6 @3xl:grid-cols-2">
                    <Profile onOpen={setOpen} />
                    <Methods onOpen={setOpen} />
                </div>
                <Sessions />
                <DeleteCard />
            </div>
            <FormShell onClose={close} open={open === "name"}>
                <NameBody name={profile?.name ?? ""} onClose={close} />
            </FormShell>
            <EmailDialog onClose={close} open={open === "email"} />
            <FormShell onClose={closeRefreshing} open={open === "password"}>
                <ChangePasswordBody onClose={closeRefreshing} />
            </FormShell>
            <FormShell onClose={close} open={open === "addPassword"}>
                <AddPasswordBody email={profile?.email ?? ""} />
            </FormShell>
        </>
    );
}
