import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useState } from "react";
import { Alert } from "react-native";

import { ContentSheet } from "@/components/content-sheet";
import type { CalculatorProfile } from "@/data/calculator-profiles";
import { useTranslation } from "@/i18n/context";

import { ProfileEditor } from "./profile-editor";
import { calculatorSession, useCalculatorSession } from "./session-store";

export function CalculatorProfileScreen() {
    const t = useTranslation();
    const router = useRouter();
    const { from, id } = useLocalSearchParams<{ from?: string; id?: string }>();
    const { intent, profiles, selectedId } = useCalculatorSession();
    const profile = id === undefined ? null : (profiles?.find((item) => item.id === id) ?? null);
    const title = profile === null ? t("calculator.payment.newProfile") : t("calculator.profile.edit");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const save = async (next: CalculatorProfile) => {
        setSaving(true);
        setError(null);
        try {
            await calculatorSession.saveProfile(next);
            calculatorSession.select(next);
        } catch {
            setError(t("calculator.payment.saveFailed"));
            setSaving(false);
            return;
        }
        setSaving(false);
        if (from === "request") {
            router.back();
            return;
        }
        // Share keeps the sheet the user came from underneath; faking a step there again would stack a second one.
        if (intent === "share") {
            router.dismissTo("/calculator/share");
            return;
        }
        router.replace("/calculator/request");
    };

    const removeConfirmed = async (target: CalculatorProfile) => {
        setSaving(true);
        setError(null);
        try {
            await calculatorSession.removeProfile(target.id);
        } catch {
            setError(t("calculator.payment.saveFailed"));
            setSaving(false);
            return;
        }
        if (selectedId === target.id) {
            calculatorSession.select(null);
        }
        setSaving(false);
        router.dismissTo("/calculator/payment");
    };

    const remove = (target: CalculatorProfile) => {
        Alert.alert(t("calculator.profile.deleteTitle"), t("calculator.profile.deleteBody"), [
            { style: "cancel", text: t("common.cancel") },
            {
                onPress: () => {
                    void removeConfirmed(target);
                },
                style: "destructive",
                text: t("calculator.profile.deleteAction"),
            },
        ]);
    };

    return (
        <>
            <Stack.Screen options={{ title }} />
            <ContentSheet closePlacement="right" title={title}>
                <ProfileEditor
                    onCancel={() => router.back()}
                    onDelete={remove}
                    onSave={(next) => {
                        void save(next);
                    }}
                    profile={profile}
                    saveError={error}
                    saving={saving}
                />
            </ContentSheet>
        </>
    );
}
