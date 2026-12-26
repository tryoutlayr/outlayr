import { useLocalSearchParams } from "expo-router";

import { NewTransaction } from "@/screens/transaction/new";
import type { EntryParams } from "@/state/entry-params";

export default function NewTransactionScreen() {
    // Quick actions and Siri seed the amount, income and note. Inside the app, `from` copies a row and
    // `startRow` attributes a completed expense to the empty Log.
    const params = useLocalSearchParams<Partial<Record<keyof EntryParams | "from" | "startRow", string>>>();

    return <NewTransaction {...params} />;
}
