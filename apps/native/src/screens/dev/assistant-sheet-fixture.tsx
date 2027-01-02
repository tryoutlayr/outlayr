import { useLocalSearchParams } from "expo-router";

import { assistantById } from "@/domain/assistants";
import { AssistantSheetView } from "@/screens/settings/assistant-sheet";

import { useAssistantFixture } from "./assistant-fixtures";

type Params = Partial<Record<"fail" | "id" | "show" | "signedOut" | "surface", string>>;

/** A sheet with no server behind it: `?id=<assistant>&surface=<label>&signedOut=1`, and `useAssistantFixture`. */
export default function AssistantSheetFixture() {
    const { id = "claude", signedOut, surface, ...params } = useLocalSearchParams<Params>();
    const { result, revoke } = useAssistantFixture(params);
    const assistant = assistantById(id);
    return assistant === undefined ? null : (
        <AssistantSheetView
            assistant={assistant}
            email="alex@example.com"
            openSurface={surface}
            result={result}
            revoke={revoke}
            signedIn={signedOut === undefined}
        />
    );
}
