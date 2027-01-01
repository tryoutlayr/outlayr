import { useLocalSearchParams } from "expo-router";
import { useState } from "react";

import { CardRow } from "@/components/list/card-row";
import { LinkRow } from "@/components/list/list-row";
import { AreaPicture } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { SettingsCard } from "@/components/settings/settings-card";
import { useTimers } from "@/lib/lifecycle";

interface Section {
    id: string;
    rows: readonly number[];
}

const range = (from: number, count: number) => Array.from({ length: count }, (_, index) => from + index);

const without = (row: number) => (sections: readonly Section[]) =>
    sections
        .map((section) => ({ ...section, rows: section.rows.filter((id) => id !== row) }))
        .filter((section) => section.rows.length > 0);

const withRow = (sectionId: string, row: number) => (sections: readonly Section[]) =>
    sections.map((section) => (section.id === sectionId ? { ...section, rows: [...section.rows, row] } : section));

/** What Play does, and when: a last row, a middle one, two in one motion, a whole section, a row that comes. */
const SCRIPT = [
    [800, without(3)],
    [2000, without(5)],
    [3200, without(6)],
    [3290, without(2)],
    [4400, without(4)],
    [5600, withRow("Today", 7)],
] as const;

/** Cards that lose and gain rows: `?rows=<rows of the last card>`. A tap on a row removes it. */
export default function SettingsRowsFixture() {
    const { rows = "2" } = useLocalSearchParams<{ rows?: string }>();
    const start: readonly Section[] = [
        { id: "Today", rows: range(1, 3) },
        { id: "Yesterday", rows: range(4, 3) },
        { id: "Last week", rows: range(10, Number(rows)) },
    ];
    const [sections, setSections] = useState(start);
    const timers = useTimers();

    const play = () => {
        timers.clear();
        setSections(start);
        for (const [delayMs, change] of SCRIPT) {
            timers.after(delayMs, () => setSections(change));
        }
    };

    return (
        <AreaPage
            area="automation"
            header={<AreaPicture caption="Tap a row to remove it" title="Rows that come and go" />}
            title="Rows"
        >
            <SettingsCard>
                <LinkRow icon="Clock01" onPress={play} title="Play" />
            </SettingsCard>
            {sections.map((section) => (
                <SettingsCard
                    footer={section.id === "Yesterday" ? "A footer under the card." : undefined}
                    key={section.id}
                    leaves
                    title={section.id}
                >
                    {section.rows.map((row) => (
                        <CardRow key={row}>
                            <LinkRow
                                detail="A detail under the title"
                                icon="Bell"
                                onPress={() => setSections(without(row))}
                                title={`Row ${row}`}
                                value="7:37 AM"
                            />
                        </CardRow>
                    ))}
                </SettingsCard>
            ))}
            <SettingsCard footer="This card only moves." title="Below">
                <LinkRow icon="Globe" title="A row that stays" value="USD" />
            </SettingsCard>
        </AreaPage>
    );
}
