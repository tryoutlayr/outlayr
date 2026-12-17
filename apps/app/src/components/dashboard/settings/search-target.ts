import type { SectionId } from "./directory";

export interface TargetRequest {
    fieldId?: string;
    label: string;
    section: SectionId;
}

let pending: TargetRequest | null = null;

export function requestSettingTarget(request: TargetRequest) {
    pending = request;
}

export function takeSettingTarget(): TargetRequest | null {
    const next = pending;
    pending = null;
    return next;
}
