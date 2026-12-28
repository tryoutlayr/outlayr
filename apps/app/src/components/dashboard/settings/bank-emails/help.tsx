import { useIntlayer } from "react-intlayer";

import { AddressPart, Foot, GetHelp, Lead, Numbered, Part, Say, Split, ViewButton } from "./parts";

export function NothingArrived({ address }: { address: string }) {
    const { help } = useIntlayer("dashboard-bank-email-guide");
    return (
        <Split>
            <Lead title={help.heading}>{help.body}</Lead>
            <AddressPart address={address} />
            <Part title={help.what}>
                <Numbered
                    items={[
                        { key: "to", text: help.check1 },
                        { key: "from", text: help.check2 },
                        { key: "action", text: help.check3 },
                    ]}
                />
            </Part>
            <Say>{help.duplicates}</Say>
            <Foot start={<GetHelp />}>
                <ViewButton back variant="default">
                    {help.back}
                </ViewButton>
            </Foot>
        </Split>
    );
}

export function NoConfirmation({ address }: { address: string }) {
    const { gmail, help } = useIntlayer("dashboard-bank-email-guide");
    return (
        <Split>
            <Lead title={help.confirmHeading}>{help.confirmBody}</Lead>
            <AddressPart address={address} />
            <Part title={help.inGmail}>
                <Numbered
                    items={[
                        { key: "address", text: help.confirm1 },
                        { key: "resend", text: help.confirm2 },
                        { key: "return", text: help.confirm3 },
                    ]}
                />
            </Part>
            <Say>{gmail.keepOff}</Say>
            <Foot start={<GetHelp />}>
                <ViewButton back variant="default" view="guide">
                    {help.back}
                </ViewButton>
            </Foot>
        </Split>
    );
}
