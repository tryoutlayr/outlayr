import HandshakeIcon from "@hugeicons-pro/core-stroke-rounded/HandshakeIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { institutionById } from "@outlayr/money/institution-map";

import { CategoryIconTile } from "@/components/category-icon-tile";
import { useMerchantMark } from "@/hooks/use-merchant-mark";
import { useColors } from "@/theme/use-colors";

const MERCADO_PAGO_DOMAIN = institutionById("mercado-pago")?.domain ?? "mercadopago.com";

function handshakeGlyph({ color, size }: { color: string; size: number }) {
    return <HugeiconsIcon color={color} icon={HandshakeIcon} size={size} strokeWidth={1.9} />;
}

export function MercadoPagoMark({ size }: { size: number }) {
    const colors = useColors();
    const radius = Math.round(size / 4);
    const uri = useMerchantMark(null, MERCADO_PAGO_DOMAIN);
    if (uri === null) {
        return (
            <CategoryIconTile
                color={colors.tint}
                glyph={handshakeGlyph}
                icon={null}
                radius={radius}
                size={size}
                type="solid"
            />
        );
    }
    return (
        <CategoryIconTile color={colors.muted} icon={null} imageUri={uri} radius={radius} size={size} type="solid" />
    );
}
