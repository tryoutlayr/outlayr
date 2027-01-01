import * as Schema from "effect/Schema";
import { Image } from "expo-image";
import { useLocalSearchParams } from "expo-router";
import { useState } from "react";
import { View } from "react-native";

import oriHappy from "@/assets/images/ori/happy.webp";
import oriPoint from "@/assets/images/ori/point.webp";
import { AmountsHiddenContext } from "@/components/amount-text";
import { AssistantMark } from "@/components/assistant-mark";
import { ASSISTANT_MARKS } from "@/components/assistant-marks";
import type { AssistantMarkId } from "@/components/assistant-marks";
import { ChoiceRow, LinkRow, PickerRow, ToggleRow } from "@/components/list/list-row";
import { AreaAmount, AreaCentered, AreaPicture } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { AreaTile, AreaTilePair } from "@/components/settings/area-tile";
import { IconTile } from "@/components/settings/icon-tile";
import { LogoGrid } from "@/components/settings/logo-grid";
import { LogoStack, LogoTile } from "@/components/settings/logo-tile";
import { SegmentedRow } from "@/components/settings/segmented-row";
import { SettingsCard } from "@/components/settings/settings-card";
import { StepList } from "@/components/settings/step-list";
import { Text } from "@/components/text";
import { SETTINGS_AREAS } from "@/theme/contrast-pairs";

const noop = () => undefined;

const isArea = Schema.is(Schema.Literals(SETTINGS_AREAS));

const MARKS = [
    ["claude", "Claude"],
    ["chatgpt", "ChatGPT"],
    ["gemini", "Gemini"],
    ["grok", "Grok"],
    ["codex", "Codex"],
    ["vscode", "VS Code"],
] as const satisfies readonly (readonly [AssistantMarkId, string])[];

function Mark({ id, size }: { id: AssistantMarkId; size: number }) {
    return (
        <LogoTile background={ASSISTANT_MARKS[id].background} size={size}>
            <AssistantMark id={id} size={size} />
        </LogoTile>
    );
}

const point = <Image accessible={false} contentFit="contain" source={oriPoint} style={{ height: 112, width: 112 }} />;

const HEADERS = {
    centered: (
        <AreaCentered caption="Unlock Outlayr with Face ID" title="Predeterminado">
            <IconTile icon="Shield01" size={64} />
        </AreaCentered>
    ),
    picture: <AreaPicture art={point} caption="alex@example.com" title="Alex Medina" />,
    small: <AreaPicture art={point} caption="alex@example.com" size="small" title="Alex Medina" />,
} as const;

const isHeader = Schema.is(Schema.Literals(["centered", "picture", "small"]));

const AMOUNTS = [1234.56, 1310.2, -98_765_432.1];

/**
 * Every shared Settings piece on one page: `?area=<name>&header=<amount|picture|small|centered>&long=1`.
 * The segments roll the amount and the switch hides it.
 */
export default function SettingsPiecesFixture() {
    const params = useLocalSearchParams<{ area?: string; header?: string; long?: string }>();
    const area = isArea(params.area) ? params.area : "money";
    const long = params.long === "1";
    const [on, setOn] = useState(true);
    const [segment, setSegment] = useState(0);
    const [choice, setChoice] = useState("claude");
    const bankLabel = long ? "Banknachrichten" : "Notificaciones del banco";
    const logos = MARKS.map(([id, label]) => ({
        id,
        label: id === "codex" ? bankLabel : label,
        logo: <Mark id={id} size={40} />,
        onPress: noop,
    }));

    return (
        <AreaPage
            area={area}
            footer="Page footer: one line under the last card."
            header={
                isHeader(params.header) ? (
                    HEADERS[params.header]
                ) : (
                    <AmountsHiddenContext value={!on}>
                        <AreaAmount
                            amount={AMOUNTS[segment] ?? 0}
                            art={point}
                            caption="This is how your amounts look"
                            code="USD"
                        />
                    </AmountsHiddenContext>
                )
            }
            title={long ? "Benachrichtigungseinstellungen" : area}
        >
            <SettingsCard footer="A footer under the card." title="Rows">
                <LinkRow icon="Coins01" onPress={noop} title="Link with a value" value="USD" />
                <LinkRow
                    detail={
                        long
                            ? "Automatische Sicherungen werden täglich auf diesem Gerät gespeichert"
                            : "A detail under the title"
                    }
                    icon="Calendar01"
                    onPress={noop}
                    title={long ? "Zusammenfassung der Haushaltsausgaben" : "Link with a detail"}
                    value={long ? "Jeden Montag" : "Monday"}
                />
                <LinkRow
                    leading={<Mark id="claude" size={29} />}
                    onPress={noop}
                    title="A logo and a strong value"
                    value="$45.00"
                    valueTone="strong"
                    accessibilityHint="Hold for actions"
                    accessibilityLabel="A logo, amount hidden"
                />
                <PickerRow
                    leading={<Mark id="chatgpt" size={29} />}
                    onChange={setSegment}
                    options={[
                        { label: "Day", value: 0 },
                        { label: "Week", value: 1 },
                        { label: "Month", value: 2 },
                    ]}
                    title="Menu"
                    value={segment}
                />
                <ToggleRow icon="Bell" onValueChange={setOn} title="Switch" value={on} />
                <ToggleRow
                    detail="Only on days with nothing logged. From this device, never a server."
                    icon="Bell"
                    onValueChange={setOn}
                    title="Switch with a detail"
                    value={on}
                />
                <SegmentedRow
                    icon="Clock01"
                    onChange={setSegment}
                    options={[
                        { label: long ? "Aus" : "Day", value: 0 },
                        { label: long ? "Dezent" : "Week", value: 1 },
                        { label: long ? "Maximal" : "Month", value: 2 },
                    ]}
                    title="Segments"
                    value={segment}
                />
                {long ? (
                    <SegmentedRow
                        icon="Clock01"
                        onChange={setSegment}
                        options={[
                            { label: "Ausgaben", value: 0 },
                            { label: "Einnahmen", value: 1 },
                        ]}
                        title="Two segments"
                        value={segment}
                    />
                ) : null}
                <LinkRow icon="Globe" external onPress={noop} title="External link" />
                <LinkRow destructive icon="Delete02" onPress={noop} title="Destructive" />
            </SettingsCard>
            <SettingsCard
                accessory={<Text className="text-caption font-sans-bold text-tint">1 Monat verdient</Text>}
                title="Freunde"
            >
                {MARKS.slice(0, 3).map(([id, label]) => (
                    <ChoiceRow
                        key={id}
                        label={label}
                        leading={<Mark id={id} size={29} />}
                        onPress={() => {
                            setChoice(id);
                        }}
                        selected={choice === id}
                    />
                ))}
            </SettingsCard>
            {long ? (
                <>
                    <SettingsCard
                        accessory={<Text className="text-caption text-muted">2 von 3</Text>}
                        title="Datenbanken"
                    >
                        <LinkRow icon="Bell" onPress={noop} title="Haushalt" />
                    </SettingsCard>
                    <SettingsCard
                        accessory={<Text className="text-caption text-tint">Alle ausschalten</Text>}
                        title="Benachrichtigungen"
                    >
                        <LinkRow icon="Bell" onPress={noop} title="Erinnerungen" />
                    </SettingsCard>
                    <SettingsCard
                        accessory={<Text className="text-caption text-tint">Restaurar compras</Text>}
                        title="Suscripciones compartidas"
                    >
                        <LinkRow icon="Bell" onPress={noop} title="Recordatorios" />
                    </SettingsCard>
                </>
            ) : null}
            <SettingsCard title="Logo grid">
                <LogoGrid items={logos} />
            </SettingsCard>
            <SettingsCard title="Logo rail">
                <LogoGrid items={logos} layout="rail" />
            </SettingsCard>
            <SettingsCard title="Steps">
                <StepList
                    steps={[
                        "Open Settings on your iPhone",
                        {
                            below: <Text className="text-label text-expense">https://edge.tryoutlayr.com/mcp</Text>,
                            text: "Name it Outlayr and paste this address",
                        },
                        "Turn it on",
                    ]}
                />
            </SettingsCard>
            <View className="gap-2.5">
                <AreaTile
                    area="account"
                    art={
                        <Image
                            accessible={false}
                            contentFit="contain"
                            source={oriHappy}
                            style={{ height: 64, width: 64 }}
                        />
                    }
                    detail="alex@example.com"
                    icon="UserCircle"
                    onPress={noop}
                    title="Your account"
                    wide
                />
                <AreaTilePair>
                    <AreaTile amount="$1,234.56" area="money" icon="Coins01" onPress={noop} title="Currency" />
                    <AreaTile
                        area="ledger"
                        detail={long ? "Konten, Kategorien und Zeiträume" : "4 accounts"}
                        icon="Wallet01"
                        onPress={noop}
                        title={long ? "Konten und Verlauf" : "Accounts and log"}
                    />
                </AreaTilePair>
                <AreaTilePair>
                    <AreaTile
                        area="automation"
                        art={
                            <LogoStack
                                logos={MARKS.slice(0, 3).map(([id]) => ({ id, logo: <Mark id={id} size={25} /> }))}
                            />
                        }
                        icon="WandSparkles"
                        onPress={noop}
                        detail="3 connected"
                        title={long ? "Automatisierung und KI" : "Automatización e IA"}
                    />
                    <AreaTile
                        area="notifications"
                        art={
                            <Image
                                accessible={false}
                                contentFit="contain"
                                source={oriHappy}
                                style={{ height: 44, width: 54 }}
                            />
                        }
                        detail="6 on"
                        icon="Bell"
                        onPress={noop}
                        title={long ? "Benachrichtigungen" : "Notificaciones"}
                    />
                </AreaTilePair>
                <AreaTilePair>
                    <AreaTile area="appearance" detail="System" icon="PaintBoard" onPress={noop} title="Appearance" />
                    <AreaTile
                        area="privacy"
                        detail="Face ID"
                        icon="Shield01"
                        onPress={noop}
                        status={{ label: "On", on: true }}
                        title={long ? "Sicherheit und Datenschutz" : "Seguridad y privacidad"}
                    />
                </AreaTilePair>
                <AreaTilePair>
                    <AreaTile
                        area="data"
                        detail="Backed up today"
                        icon="ArchiveRestore"
                        onPress={noop}
                        title="Your data"
                    />
                    <AreaTile area="help" detail="Chat with us" icon="HelpCircle" onPress={noop} title="Help" />
                </AreaTilePair>
            </View>
        </AreaPage>
    );
}
