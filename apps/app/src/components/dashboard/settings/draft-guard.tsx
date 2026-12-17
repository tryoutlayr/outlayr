"use client";

import { useLayoutMirror } from "@outlayr/shared/lifecycle";
import { createContext, useContext } from "react";

export interface DraftRegistration {
    dirty: boolean;
    field?: string;
    name: string | null;
}

export interface DraftGuard {
    guard: (proceed: () => void) => void;
}

export const RegisterContext = createContext<(registration: DraftRegistration | null) => void>(() => undefined);
export const GuardContext = createContext<DraftGuard>({ guard: (proceed) => proceed() });

export const useDraftGuard = () => useContext(GuardContext);

/** A text form registers its unsaved state here; route changes and editor closes ask before leaving. */
export function useDirtyGuard({ dirty, field, name }: { dirty: boolean; field?: string; name?: string }) {
    const register = useContext(RegisterContext);
    useLayoutMirror([dirty, field, name], () => {
        register({ dirty, field, name: name ?? null });
        return () => register(null);
    });
}
