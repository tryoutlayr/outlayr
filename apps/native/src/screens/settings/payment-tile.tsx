import { isPerson } from "@outlayr/money/account-kind";
import { View } from "react-native";

import { AccountTile } from "@/components/account-tile";
import { CategoryIcon } from "@/components/category-icon";
import { CategoryIconTile } from "@/components/category-icon-tile";
import type { Account } from "@/data/accounts-core";
import type { PurchaseIdentity } from "@/data/purchase-identities";
import type { UpcomingEntry } from "@/data/upcoming-merge";
import { FALLBACK_IDENTITY_COLOR, resolveTransactionIdentity } from "@/domain/transaction-identity";
import { glyphShade, tileHighlight } from "@/theme/shade";

const CORNER = 0.3;
const GLYPH = 0.6;

export interface PaymentSources {
    accountsById: ReadonlyMap<string, Account>;
    identities: ReadonlyMap<string, PurchaseIdentity>;
}

interface PaymentTileProps {
    entry: UpcomingEntry;
    size: number;
    sources: PaymentSources;
}

function identityOf(entry: UpcomingEntry, { accountsById, identities }: PaymentSources) {
    if (entry.kind === "transaction") {
        return { ...resolveTransactionIdentity(entry.transaction), imageUri: entry.transaction.imageUri };
    }
    const { due } = entry;
    const purchase = due.kind === "cuota" && due.purchase !== null ? identities.get(due.purchase.id) : undefined;
    const account = accountsById.get(due.accountId);
    return (
        purchase ?? {
            color: account?.imageColor ?? account?.customColor ?? FALLBACK_IDENTITY_COLOR,
            emoji: account?.emoji ?? null,
            icon: account?.icon ?? null,
            imageUri: account?.imageUri ?? null,
        }
    );
}

/** What a payment is for, drawn like the page's icon tiles: a white glyph on its colour, or its photo or emoji. */
export function PaymentTile({ entry, size, sources }: PaymentTileProps) {
    const radius = size * CORNER;
    const account = entry.kind === "due" ? sources.accountsById.get(entry.due.accountId) : undefined;
    const { color, emoji, icon, imageUri } = identityOf(entry, sources);
    if (account !== undefined && isPerson(account) && !imageUri && !icon) {
        return <AccountTile account={account} radius={radius} size={size} />;
    }
    if (imageUri || (!icon && emoji)) {
        return (
            <CategoryIconTile
                color={color}
                emoji={emoji}
                icon={icon}
                imageUri={imageUri}
                radius={radius}
                size={size}
                type="solid"
            />
        );
    }
    // A user's colour can be pale. The shade that reads on paper also carries a white glyph, in either theme.
    const ground = glyphShade(color, false);
    return (
        <View
            className="items-center justify-center"
            style={{
                borderCurve: "continuous",
                borderRadius: radius,
                experimental_backgroundImage: `linear-gradient(${tileHighlight(ground)}, ${ground})`,
                height: size,
                width: size,
            }}
        >
            <CategoryIcon color="#ffffff" name={icon} size={Math.round(size * GLYPH)} type="solid" />
        </View>
    );
}
