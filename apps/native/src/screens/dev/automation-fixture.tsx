import * as Schema from "effect/Schema";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { Platform } from "react-native";

import { AssistantMark } from "@/components/assistant-mark";
import type { AssistantMarkId } from "@/components/assistant-marks";
import { AreaCentered } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { ConnectedLogos } from "@/components/settings/connected-logos";
import { BankLogo, ConnectionLogo } from "@/components/settings/connection-logo";
import type { ConnectionLogoId } from "@/components/settings/connection-logo";
import type { ConnectionState } from "@/components/settings/connection-status";
import type { Connection, ConnectionOffer } from "@/screens/settings/connections";
import { HubPage } from "@/screens/settings/integrations";

function mark(id: ConnectionLogoId) {
    return function Logo(size: number) {
        return <ConnectionLogo id={id} size={size} />;
    };
}

function assistant(id: AssistantMarkId) {
    return function Logo(size: number) {
        return <AssistantMark id={id} size={size} />;
    };
}

const ANDROID = Platform.OS === "android";

const APPS = [
    {
        detail: "Last payment: today, 9:12\u00A0AM",
        id: "wallet",
        logo: mark(ANDROID ? "googleWallet" : "applePay"),
        title: ANDROID ? "Google Wallet and banks" : "Apple Pay",
    },
    { detail: "Last sync at 9:12\u00A0AM", id: "mercado-pago", logo: mark("mercadoPago"), title: "Mercado Pago" },
    {
        detail: "Last used: yesterday, 6:40\u00A0PM",
        id: "bank-notifications",
        logo: mark("bankNotifications"),
        title: "Bank notifications",
    },
    { id: "emails", logo: mark("gmail"), title: "Bank emails" },
    {
        detail: "2 accounts, pulled today",
        id: "bank-chase",
        logo: (size: number) => <BankLogo institution="Chase" size={size} />,
        title: "Chase",
    },
    { id: "zapier", logo: mark("zapier"), title: "Zapier" },
    { id: "ifttt", logo: mark("ifttt"), title: "IFTTT" },
    { id: "tasker", logo: mark("tasker"), title: "Tasker" },
    { id: "webhooks", logo: mark("webhooks"), title: "Webhooks" },
] as const satisfies readonly FixtureApp[];

const ASSISTANT_APPS = [
    { detail: "Last used: today", id: "claude", logo: assistant("claude"), title: "Claude" },
    { detail: "Not used yet", id: "chatgpt", logo: assistant("chatgpt"), title: "ChatGPT" },
    { id: "gemini", logo: assistant("gemini"), title: "Gemini" },
    { id: "grok", logo: assistant("grok"), title: "Grok" },
    { id: "codex", logo: assistant("codex"), title: "Codex" },
    { id: "others", logo: assistant("vscode"), title: "Others" },
] as const satisfies readonly FixtureApp[];

type FixtureApp = Pick<Connection, "detail" | "id" | "logo" | "title">;

const NEXT_STATE = { active: "expired", ended: null, expired: "paused", paused: "ended" } as const satisfies Record<
    ConnectionState,
    ConnectionState | null
>;

type States = ReadonlyMap<string, ConnectionState>;

const THREE = [
    ["bank-chase", "active"],
    ["claude", "active"],
    ["wallet", "active"],
] as const;

const START = {
    many: new Map<string, ConnectionState>([
        ...THREE,
        ["chatgpt", "active"],
        ["emails", "paused"],
        ["mercado-pago", "expired"],
    ]),
    none: new Map<string, ConnectionState>(),
    one: new Map<string, ConnectionState>([["wallet", "active"]]),
    three: new Map<string, ConnectionState>(THREE),
} as const satisfies Record<string, States>;

const isStart = Schema.is(Schema.Literals(["many", "none", "one", "three"]));

/**
 * The automation page in any state: `?show=<none|one|three|many>&free=<used>`. A tile connects; a row expires, then
 * pauses, ends, then leaves. `?header=<one|three>` shows the header of the pages behind it instead.
 */
export default function AutomationFixture() {
    const params = useLocalSearchParams<Params>();
    return <State key={params.show} params={params} />;
}

type Params = Partial<Record<"free" | "header" | "show", string>>;

function State({ params }: { params: Params }) {
    const [states, setStates] = useState<States>(START[isStart(params.show) ? params.show : "three"]);

    if (params.header !== undefined) {
        const single = params.header === "one";
        const logos = single
            ? [{ id: "claude", logo: <AssistantMark id="claude" size={56} /> }]
            : (["zapier", "ifttt", "tasker"] as const).map((id) => ({
                  id,
                  logo: <ConnectionLogo id={id} size={44} />,
              }));
        return (
            <AreaPage
                area="automation"
                header={
                    <AreaCentered caption={single ? "Connected. Last used: today" : "Connect almost any app"}>
                        <ConnectedLogos logos={logos} />
                    </AreaCentered>
                }
                title="Connected"
            >
                {null}
            </AreaPage>
        );
    }

    const move = (id: string, next: ConnectionState | null) => {
        const moved = new Map(states);
        if (next === null) {
            moved.delete(id);
        } else {
            moved.set(id, next);
        }
        setStates(moved);
    };
    const connectedOf = (apps: readonly FixtureApp[]): Connection[] =>
        apps.flatMap((app) => {
            const state = states.get(app.id);
            return state === undefined ? [] : [{ ...app, onPress: () => move(app.id, NEXT_STATE[state]), state }];
        });
    const offersOf = (apps: readonly FixtureApp[]): ConnectionOffer[] =>
        apps
            .filter(({ id }) => !states.has(id))
            .map(({ id, logo, title }) => ({ id, label: title, logo: logo(40), onPress: () => move(id, "active") }));

    return (
        <HubPage
            apps={offersOf(APPS)}
            assistants={offersOf(ASSISTANT_APPS)}
            connected={[...connectedOf(APPS), ...connectedOf(ASSISTANT_APPS)]}
            locked={params.free !== undefined}
            usage={{ reset: new Date(2027, 0, 1), used: Number(params.free ?? 0) }}
        />
    );
}
