import type { SectionId } from "./directory";

export interface TargetRequest {
    fieldId?: string;
    label: string;
    section: SectionId;
}

let pending: TargetRequest | null = null;
const listeners = new Set<() => void>();

export function requestSettingTarget(request: TargetRequest) {
    pending = request;
}

/** Once the way there is over. A target on the screen already open changes no address, so nothing else would tell. */
export function announceSettingTarget() {
    for (const listener of listeners) {
        listener();
    }
}

export function onSettingTarget(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function takeSettingTarget(): TargetRequest | null {
    const next = pending;
    pending = null;
    return next;
}
