import { useLocalSearchParams } from "expo-router";

import { AssistantSheet } from "@/screens/settings/assistant-sheet";

export default function AssistantRoute() {
    const { id, surface } = useLocalSearchParams<{ id: string; surface?: string }>();

    return <AssistantSheet id={id} openSurface={surface} />;
}
