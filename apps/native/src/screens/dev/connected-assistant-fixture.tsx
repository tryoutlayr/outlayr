import { useLocalSearchParams } from "expo-router";

import { ConnectedAssistantPage } from "@/screens/settings/connected-assistant";

import { useAssistantFixture } from "./assistant-fixtures";

type Params = Partial<Record<"fail" | "free" | "show", string>>;

/** The page of a connected assistant with no server behind it: `?free=1` and `useAssistantFixture`. */
export default function ConnectedAssistantFixture() {
    const { free, ...params } = useLocalSearchParams<Params>();
    const { first, result, revoke } = useAssistantFixture(params);
    return (
        <ConnectedAssistantPage
            connectionId={first?.connections[0]?.id ?? ""}
            entitled={free === undefined}
            result={result}
            revoke={revoke}
        />
    );
}
