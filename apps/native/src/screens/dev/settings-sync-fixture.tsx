import * as Schema from "effect/Schema";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { AccountStateRow } from "@/components/settings/account-row";
import { SyncView } from "@/screens/settings/sync";
import type { SyncViewProps } from "@/screens/settings/sync";

type Stage = Pick<SyncViewProps, "kind" | "owned"> & Partial<SyncViewProps["status"]> & { everythingSynced?: boolean };

const STAGES = {
    held: { heldByLimit: "accounts", kind: "active", owned: true, pending: 3 },
    never: { kind: "active", owned: true, syncedAt: null },
    off: { enabled: false, kind: "syncOff", owned: true, pending: 3 },
    receiving: { everythingSynced: false, kind: "active", owned: true },
    session: { kind: "accountRequired", owned: false, pending: 3, signedOut: true },
    synced: { kind: "active", owned: true },
    waiting: { kind: "active", owned: true, pending: 3 },
} as const satisfies Record<string, Stage>;

const isStage = Schema.is(Schema.Literals(["held", "never", "off", "receiving", "session", "synced", "waiting"]));

function StagedSync({ stage }: { stage: keyof typeof STAGES }) {
    const { kind, owned, everythingSynced = true, ...status }: Stage = STAGES[stage];
    const [on, setOn] = useState(status.enabled ?? true);
    const [syncedAt] = useState(() => new Date());
    const switchedKind = on ? "active" : "syncOff";
    const shownKind = kind === "accountRequired" ? kind : switchedKind;
    return (
        <SyncView
            accountRow={
                <AccountStateRow
                    state={{ kind: "signed-in", user: { email: "alex@example.com", name: "Alex Medina" } }}
                />
            }
            busy={false}
            everythingSynced={everythingSynced}
            kind={shownKind}
            onToggle={setOn}
            owned={owned}
            status={{ heldByLimit: null, pending: 0, signedOut: false, syncedAt, ...status, enabled: on }}
        />
    );
}

/** The Sync page in a state that needs a server to reach: `?state=<name of a stage>`. */
export default function SettingsSyncFixture() {
    const { state } = useLocalSearchParams<{ state?: string }>();
    const stage = isStage(state) ? state : "synced";
    return <StagedSync key={stage} stage={stage} />;
}
