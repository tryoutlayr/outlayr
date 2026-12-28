import { Redirect } from "expo-router";
import type { ComponentType } from "react";

import type { BankEmailOn, BankEmailState } from "@/domain/bank-email";
import { useBankEmailSetup } from "@/hooks/use-bank-emails";
import { useOpenPersonal } from "@/hooks/use-open-personal";
import { useTranslation } from "@/i18n/context";
import { activeProfileId } from "@/lib/active-profile";

import { LoadingStep, StepHeading, StepScreen, useGetHelp } from "./parts";

function InPersonal() {
    const t = useTranslation();
    const { openPersonal, switching } = useOpenPersonal();
    return (
        <StepScreen
            action={{ disabled: switching, label: t("settings.bankEmails.personal.open"), onPress: openPersonal }}
            link={useGetHelp()}
        >
            <StepHeading
                body={t("settings.bankEmails.personal.body")}
                title={t("settings.bankEmails.personal.title")}
            />
        </StepScreen>
    );
}

interface GatedProps<Setup> {
    Screen: ComponentType<{ setup: Setup }>;
}

function PersonalGate({ Screen }: GatedProps<BankEmailState>) {
    const setup = useBankEmailSetup();
    if (activeProfileId() !== undefined) {
        return <InPersonal />;
    }
    return setup.kind === "unavailable" ? <Redirect href="/settings" /> : <Screen setup={setup} />;
}

/** A link opens any of these routes directly, so each one passes the gate by itself. */
export const inPersonal = (Screen: ComponentType<{ setup: BankEmailState }>) =>
    function BankEmailRoute() {
        return <PersonalGate Screen={Screen} />;
    };

function AddressGate({ Screen, setup }: GatedProps<BankEmailOn> & { setup: BankEmailState }) {
    if (setup.kind === "loading") {
        return <LoadingStep />;
    }
    return setup.kind === "on" ? <Screen setup={setup} /> : <Redirect href="/settings/integrations/emails" />;
}

/** For the screens that mean nothing without an address. The first screen says what is missing. */
export const withAddress = (Screen: ComponentType<{ setup: BankEmailOn }>) =>
    inPersonal(({ setup }) => <AddressGate Screen={Screen} setup={setup} />);
