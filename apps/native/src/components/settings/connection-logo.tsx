import BankIcon from "@hugeicons-pro/core-solid-rounded/BankIcon";
import Wallet01Icon from "@hugeicons-pro/core-solid-rounded/Wallet01Icon";
import WebhookIcon from "@hugeicons-pro/core-stroke-rounded/WebhookIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { resolveInstitutionDomain } from "@outlayr/money/institution-map";
import { merchantKey } from "@outlayr/money/merchant-key";
import { Image } from "expo-image";
import type { ImageRequireSource } from "react-native";
import { View } from "react-native";
import { SvgXml } from "react-native-svg";

import citiMark from "@/assets/images/connections/citi.webp";
import mercadoPagoMark from "@/assets/images/connections/mercado-pago.png";
import taskerMark from "@/assets/images/connections/tasker.webp";
import { CONNECTION_MARKS } from "@/components/connection-marks";
import type { ConnectionMarkId } from "@/components/connection-marks";
import { OutlayrMark } from "@/components/outlayr-mark";
import { useMerchantMark } from "@/hooks/use-merchant-mark";
import { useColors } from "@/theme/use-colors";

import { IconTile } from "./icon-tile";
import { LogoTile } from "./logo-tile";

/** `scale` is the image's share of its tile. */
const IMAGES = {
    citi: { scale: 0.72, source: citiMark },
    mercadoPago: { scale: 1, source: mercadoPagoMark },
    tasker: { scale: 1, source: taskerMark },
} as const satisfies Record<string, { scale: number; source: ImageRequireSource }>;

type ImageId = keyof typeof IMAGES;

export type ConnectionLogoId = ConnectionMarkId | ImageId | "bankNotifications" | "banks" | "googleWallet" | "webhooks";

export interface ConnectionLogoProps {
    id: ConnectionLogoId;
    size?: number;
}

const GRID_SIZE = 40;
/** Google Wallet's tile is white in both schemes, so its glyph is one colour too. */
const WALLET_GLYPH = "#425c93";
const BANKS = ["bofa", "wells", "citi", "amex"] as const satisfies readonly ConnectionLogoId[];

const isImage = (id: ConnectionMarkId | ImageId): id is ImageId => id in IMAGES;

/** The tile of anything Outlayr connects to that is not one bank (`BankLogo`) or one assistant (`AssistantMark`). */
export function ConnectionLogo({ id, size = GRID_SIZE }: ConnectionLogoProps) {
    const colors = useColors();
    switch (id) {
        case "bankNotifications": {
            return <IconTile icon="Bell" size={size} />;
        }
        case "banks": {
            return (
                <View
                    className="flex-row flex-wrap content-between justify-between"
                    style={{ height: size, width: size }}
                >
                    {BANKS.map((bank) => (
                        <ConnectionLogo id={bank} key={bank} size={size * 0.45} />
                    ))}
                </View>
            );
        }
        case "googleWallet": {
            return (
                <LogoTile size={size}>
                    <HugeiconsIcon color={WALLET_GLYPH} icon={Wallet01Icon} size={Math.round(size * 0.6)} />
                </LogoTile>
            );
        }
        case "webhooks": {
            return (
                <LogoTile background={colors.border} size={size}>
                    <HugeiconsIcon
                        color={colors.foreground}
                        icon={WebhookIcon}
                        size={Math.round(size * 0.55)}
                        strokeWidth={2.2}
                    />
                </LogoTile>
            );
        }
        default: {
            if (isImage(id)) {
                const { scale, source } = IMAGES[id];
                return (
                    <LogoTile size={size}>
                        <Image
                            accessible={false}
                            contentFit="contain"
                            source={source}
                            style={{ height: size * scale, width: size * scale }}
                        />
                    </LogoTile>
                );
            }
            const mark = CONNECTION_MARKS[id];
            return (
                <LogoTile background={mark.background} size={size}>
                    <SvgXml height={size * mark.scale} width={size * mark.scale} xml={mark.xml} />
                </LogoTile>
            );
        }
    }
}

/** One bank's own logo, or a bank glyph while it has none. */
export function BankLogo({ institution, size = GRID_SIZE }: { institution: string; size?: number }) {
    const colors = useColors();
    const uri = useMerchantMark(null, resolveInstitutionDomain(merchantKey(institution)));
    return uri === null ? (
        <LogoTile background={colors.border} size={size}>
            <HugeiconsIcon color={colors.foreground} icon={BankIcon} size={Math.round(size * 0.55)} />
        </LogoTile>
    ) : (
        <LogoTile size={size}>
            <Image accessible={false} contentFit="cover" source={uri} style={{ height: size, width: size }} />
        </LogoTile>
    );
}

/** Outlayr's own tile, at the other end of a connection. */
export function OutlayrLogo({ size = 56 }: { size?: number }) {
    return (
        <View
            className="items-center justify-center bg-[#f2efe8]"
            style={{
                borderCurve: "continuous",
                borderRadius: size * 0.225,
                boxShadow: "0 4px 14px rgba(23, 21, 15, 0.16)",
                height: size,
                width: size,
            }}
        >
            <OutlayrMark color="#17150f" size={size * 0.64} />
        </View>
    );
}
