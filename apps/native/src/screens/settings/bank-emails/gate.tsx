import type { ComponentType } from "react";

import { AreaPicture } from "@/components/settings/area-header";
import type { BankEmailOn, BankEmailState } from "@/domain/bank-email";
import { useBankEmailSetup } from "@/hooks/use-bank-emails";
import { useOpenPersonal } from "@/hooks/use-open-personal";
import { useTranslation } from "@/i18n/context";
import { activeProfileId } from "@/lib/active-profile";
import { PageRedirect } from "@/navigation/page-router";

import { LoadingStep, StepScreen, useGetHelp } from "./parts";

function InPersonal() {
    const t = useTranslation();
    const { openPersonal, switching } = useOpenPersonal();
    return (
        <StepScreen
            action={{ disabled: switching, label: t("settings.bankEmails.personal.open"), onPress: openPersonal }}
            header={
                <AreaPicture
                    caption={t("settings.bankEmails.personal.body")}
                    title={t("settings.bankEmails.personal.title")}
                />
            }
            link={useGetHelp()}
        />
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
    return setup.kind === "unavailable" ? <PageRedirect href="/settings" /> : <Screen setup={setup} />;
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
    return setup.kind === "on" ? <Screen setup={setup} /> : <PageRedirect href="/settings/integrations/emails" />;
}

/** For the screens that mean nothing without an address. The first screen says what is missing. */
export const withAddress = (Screen: ComponentType<{ setup: BankEmailOn }>) =>
    inPersonal(({ setup }) => <AddressGate Screen={Screen} setup={setup} />);
