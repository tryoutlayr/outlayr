import { convexClient } from "@convex-dev/better-auth/client/plugins";
import { emailOTPClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";

export const authClient = createAuthClient({ plugins: [convexClient(), emailOTPClient()] });

export async function hasSession() {
    const { data, error } = await authClient.getSession();
    if (error) {
        throw new Error(`Session check failed with ${error.status}`);
    }
    return data !== null;
}
