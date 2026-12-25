export type ClaimStatusKind = "expired" | "full" | "generic" | "invalid" | "lapsed" | "own";

export function claimStatusKind(status: string): ClaimStatusKind {
    switch (status) {
        case "claimed":
        case "invalid": {
            return "invalid";
        }
        case "expired": {
            return "expired";
        }
        case "full": {
            return "full";
        }
        case "own": {
            return "own";
        }
        case "ownerLapsed": {
            return "lapsed";
        }
        default: {
            return "generic";
        }
    }
}
