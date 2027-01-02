import type { ComponentProps } from "react";

import { MaterialListItem } from "@/components/list/material-list-item";

import type { ConnectionRow as IosConnectionRow } from "./connection-row";
import { ConnectionStatus } from "./connection-status";

export type { ConnectionRowProps } from "./connection-row";

export const CONNECTION_ROW_LOGO = 31;

export function ConnectionRow({ detail, logo, onPress, state, title }: ComponentProps<typeof IosConnectionRow>) {
    return (
        <MaterialListItem
            accessibilityRole="button"
            leading={logo}
            onPress={onPress}
            supporting={[detail]}
            title={title}
            trailing={<ConnectionStatus state={state} />}
        />
    );
}
