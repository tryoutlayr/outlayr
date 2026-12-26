import { ScrollView } from "react-native";

import { useDatabase } from "@/contexts/local-data-context";
import { useNow } from "@/data/use-now";
import { useReadableGutter } from "@/navigation/screen-frame";
import { useBarInset } from "@/navigation/tab-bar";
import { YearView } from "@/screens/budgets/plan/year-view";

export default function YearPlanScreen() {
    const db = useDatabase();
    const nowMs = useNow();
    const paddingHorizontal = useReadableGutter(20);
    const barInset = useBarInset();
    return (
        <ScrollView
            className="bg-background"
            contentContainerStyle={{ flexGrow: 1, paddingBottom: 40, paddingHorizontal }}
            contentInset={barInset}
            contentInsetAdjustmentBehavior="automatic"
            style={{ flex: 1 }}
        >
            <YearView db={db} nowMs={nowMs} />
        </ScrollView>
    );
}
