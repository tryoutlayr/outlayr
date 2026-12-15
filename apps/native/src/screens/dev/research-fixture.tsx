import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import { ResearchPrompt } from "@/components/research-prompt";
import { Text } from "@/components/text";

function ResetButton({ onPress }: { onPress: () => void }) {
    return (
        <Pressable
            accessibilityRole="button"
            className="mt-4 min-h-11 justify-center active:opacity-60"
            onPress={onPress}
        >
            <Text className="text-tint text-subtitle font-sans-semibold">Reset prompt</Text>
        </Pressable>
    );
}

function ShortcutFixture() {
    const [added, setAdded] = useState(0);
    const [dismissed, setDismissed] = useState(false);
    return (
        <ScrollView contentContainerClassName="pt-safe pb-safe-offset-6 px-5">
            {dismissed ? null : (
                <ResearchPrompt
                    kind="shortcut"
                    onAdd={() => setAdded((n) => n + 1)}
                    onClose={() => setDismissed(true)}
                />
            )}
            {added > 0 ? (
                <Text className="text-muted text-footnote pt-2">{`Added another entry: ${added}`}</Text>
            ) : null}
            {dismissed ? <Text className="text-muted text-footnote pt-2">Shortcut dismissed</Text> : null}
            {dismissed || added > 0 ? (
                <ResetButton
                    onPress={() => {
                        setAdded(0);
                        setDismissed(false);
                    }}
                />
            ) : null}
        </ScrollView>
    );
}

function SurveyFixture({ kind, startOpen }: { kind: "entry" | "automatic"; startOpen: boolean }) {
    const [open, setOpen] = useState(startOpen);
    const [answered, setAnswered] = useState<number | null>(null);
    const [dismissed, setDismissed] = useState(false);
    return (
        <ScrollView contentContainerClassName="pt-safe pb-safe-offset-6 px-5">
            {dismissed || answered !== null ? null : (
                <ResearchPrompt
                    kind={kind}
                    onAnswer={(index) => {
                        setAnswered(index);
                        setOpen(false);
                    }}
                    onClose={() => {
                        setOpen(false);
                        setDismissed(true);
                    }}
                    onOpen={() => setOpen(true)}
                    open={open}
                />
            )}
            {answered === null ? null : (
                <View className="pt-2">
                    <Text className="text-muted text-footnote">{`Answer recorded: index ${answered}`}</Text>
                </View>
            )}
            {dismissed ? <Text className="text-muted text-footnote pt-2">Invitation dismissed</Text> : null}
            {dismissed || answered !== null ? (
                <ResetButton
                    onPress={() => {
                        setAnswered(null);
                        setDismissed(false);
                        setOpen(startOpen);
                    }}
                />
            ) : null}
        </ScrollView>
    );
}

export function ResearchFixture({
    kind,
    startOpen = false,
}: {
    kind: "shortcut" | "entry" | "automatic";
    startOpen?: boolean;
}) {
    if (kind === "shortcut") {
        return <ShortcutFixture />;
    }
    return <SurveyFixture kind={kind} startOpen={startOpen} />;
}
