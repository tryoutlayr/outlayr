import { useIntlayer } from "react-intlayer";

import { Sampled, useSample } from "@/components/dashboard/shell/sampled";

import { InstallmentsScreen } from "./installments-screen";

const NO_SEARCH = {};
const STAY = () => undefined;

export function InstallmentsListSkeleton() {
    const { loadingLabel } = useIntlayer("dashboard");
    const sample = useSample();
    return (
        <Sampled label={loadingLabel.value} sample={sample}>
            <InstallmentsScreen search={NO_SEARCH} setSearch={STAY} />
        </Sampled>
    );
}
