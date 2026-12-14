import { AuthFailure, failureKey } from "@/lib/account";

export type AccountFailure = "codeLimited" | "save" | "sendLimited" | "wrongCode";
export type AccountLimit = "send" | "code";

export function accountFailure(cause: unknown, limit?: AccountLimit): AccountFailure {
    if (!(cause instanceof AuthFailure)) {
        return "save";
    }
    const key = failureKey(cause);
    if (key === "rateLimited" && limit !== undefined) {
        return limit === "send" ? "sendLimited" : "codeLimited";
    }
    if (key === "code" && limit === "code") {
        return "wrongCode";
    }
    return "save";
}
