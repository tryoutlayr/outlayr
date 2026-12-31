import { useLocalSearchParams } from "expo-router";

import { ConnectedAssistant } from "@/screens/settings/connected-assistant";

export default function ConnectedAssistantRoute() {
    const { id } = useLocalSearchParams<{ id: string }>();

    return <ConnectedAssistant connectionId={id} />;
}
