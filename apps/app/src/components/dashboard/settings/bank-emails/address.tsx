import { useIntlayer } from "react-intlayer";

import { Button } from "@/components/ui/button";
import { writeGuide } from "@/lib/bank-emails";

import { useSaveSettings } from "../parts";
import { FiledRow } from "./emails";
import type { Email } from "./emails";
import { AddressPart, Foot, GetHelp, Lead, Part, Say, SideTitle, Split, ViewButton } from "./parts";

export function FirstEmail({ address }: { address: string }) {
    const { common, first } = useIntlayer("dashboard-bank-emails");
    return (
        <Split
            side={
                <>
                    <SideTitle>{first.privacy}</SideTitle>
                    <p>{first.privacy1}</p>
                    <p>{first.privacy2}</p>
                </>
            }
        >
            <Lead key="lead" title={first.heading}>
                {first.body}
            </Lead>
            <AddressPart address={address} key="address" />
            <Say key="keep">{common.keepBankEmail}</Say>
            <Part
                action={
                    <ViewButton size="sm" view="help">
                        {common.nothingArrived}
                    </ViewButton>
                }
                key="waiting"
                title={first.waiting}
            >
                <Say>{first.leave}</Say>
            </Part>
            <Foot key="foot" start={<GetHelp />}>
                <ViewButton variant="default" view="forwarding">
                    {first.automatic}
                </ViewButton>
            </Foot>
        </Split>
    );
}

export function Landed({ address, email }: { address: string; email: Email | null }) {
    const { common, landed } = useIntlayer("dashboard-bank-emails");
    const save = useSaveSettings();
    return (
        <Split>
            <Lead key="lead" title={landed.heading}>
                {landed.body}
            </Lead>
            {email ? (
                <Part key="entry" title={common.toReview}>
                    <FiledRow email={email} />
                </Part>
            ) : null}
            <AddressPart address={address} key="address" />
            <Part key="automatic" title={landed.automatic}>
                <Say>{landed.automaticBody}</Say>
                <Say>{landed.byHand}</Say>
            </Part>
            <Foot key="foot" start={<GetHelp />}>
                <Button onClick={() => save(writeGuide(null))} variant="outline">
                    {landed.keep}
                </Button>
                <ViewButton variant="default" view="forwarding">
                    {landed.setUp}
                </ViewButton>
            </Foot>
        </Split>
    );
}
