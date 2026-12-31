import { useLocalSearchParams } from "expo-router";

import { ConnectedAssistant } from "@/screens/settings/connected-assistant";

export default function ConnectedAssistantRoute() {
    const { key, name = "" } = useLocalSearchParams<{ key: string; name?: string }>();

    return <ConnectedAssistant appKey={key} name={name} />;
}
