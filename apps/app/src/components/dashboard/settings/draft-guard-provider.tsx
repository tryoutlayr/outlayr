"use client";

import { useOnChange } from "@outlayr/shared/lifecycle";
import { useBlocker, useLocation } from "@tanstack/react-router";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { SettingsConfirmDialog } from "./dialog-footer";
import { GuardContext, RegisterContext } from "./draft-guard";
import type { DraftRegistration } from "./draft-guard";

const focusField = (field: string | undefined) => {
    if (!field) {
        return;
    }
    setTimeout(() => {
        const row = document.querySelector<HTMLElement>(`[data-setting-field="${field}"]`);
        const control = row?.querySelector<HTMLElement>(
            "[data-setting-control], input, textarea, select, button, [tabindex]:not([tabindex='-1'])"
        );
        control?.focus();
    }, 0);
};

export function SettingsDraftProvider({ children }: { children: ReactNode }) {
    const copy = useIntlayer("dashboard-settings");
    const location = useLocation({ select: (each) => each.href });
    const [draft, setDraft] = useState<DraftRegistration | null>(null);
    const [pending, setPending] = useState<{ run: () => void } | null>(null);
    const dirty = draft?.dirty ?? false;
    const blocker = useBlocker({
        disabled: !dirty,
        shouldBlockFn: () => true,
        withResolver: true,
    });
    useOnChange([location], () => {
        setPending(null);
        return undefined;
    });
    const open = blocker.status === "blocked" || pending !== null;
    const decided = useRef(false);
    const decide = (discard: boolean) => {
        if (blocker.status === "blocked") {
            if (discard) {
                blocker.proceed();
            } else {
                blocker.reset();
            }
        }
        if (pending !== null) {
            const { run } = pending;
            setPending(null);
            if (discard) {
                run();
            }
        }
        if (!discard) {
            focusField(draft?.field);
        }
    };
    const guard = (proceed: () => void) => {
        if (dirty) {
            setPending({ run: proceed });
            return false;
        }
        proceed();
        return true;
    };
    const name = draft?.name ?? "";
    const body = name === "" ? copy.frame.discardBodyGeneric : copy.frame.discardBody({ name });
    return (
        <RegisterContext value={setDraft}>
            <GuardContext value={{ guard }}>
                {children}
                <SettingsConfirmDialog
                    action={copy.frame.discard}
                    body={body}
                    cancel={copy.account.cancel}
                    onAction={() => {
                        decided.current = true;
                        decide(true);
                    }}
                    onOpenChange={(next) => {
                        if (next) {
                            return;
                        }
                        if (decided.current) {
                            decided.current = false;
                            return;
                        }
                        decide(false);
                    }}
                    open={open}
                    title={copy.frame.discardTitle}
                    tone="destructive"
                />
            </GuardContext>
        </RegisterContext>
    );
}
