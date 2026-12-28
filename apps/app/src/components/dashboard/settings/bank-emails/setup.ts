import type { api } from "@outlayr/backend/convex/_generated/api";
import type { FunctionReturnType } from "convex/server";

/** What the backend says about an address that exists. */
export type Setup = Extract<FunctionReturnType<typeof api.bankEmail.setup>, { kind: "on" }>;
