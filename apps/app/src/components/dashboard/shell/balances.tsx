import { Link } from "@tanstack/react-router";
import { useIntlayer } from "react-intlayer";

import { AccountTile } from "@/components/ledger/tiles";
import { viewTransition } from "@/lib/motion";

import { useAccountRows } from "./account-rows";

const SHOWN = 3;
const LINK = "hover:text-app-ink focus-visible:outline-app-tint rounded-app-xs outline-none focus-visible:outline-2";

/** The first accounts at the top of every desktop page. It keeps its height while the ledger loads. */
export function Balances() {
    const rows = useAccountRows();
    const copy = useIntlayer("dashboard-shell").sidebarAccounts;
    const hidden = rows ? rows.length - SHOWN : 0;
    return (
        <section
            aria-label={copy.label.value}
            className="text-app-label text-app-muted hidden h-(--app-balances) shrink-0 px-6 lg:block"
            data-balances
        >
            <div className="border-app-rule flex h-full items-center gap-5 border-b xl:justify-end">
                <Link
                    activeOptions={{ exact: true }}
                    className={`${LINK} text-app-ink font-semibold`}
                    to="/accounts"
                    viewTransition={viewTransition("push-left")}
                >
                    {copy.label}
                </Link>
                {rows?.length === 0 ? <span>{copy.empty}</span> : null}
                {rows?.slice(0, SHOWN).map(({ figure, id, look, name, title }) => (
                    <Link
                        className={`${LINK} text-app-ink flex min-w-0 items-center gap-2`}
                        key={id}
                        params={{ accountId: id }}
                        title={title}
                        to="/accounts/$accountId"
                        viewTransition={viewTransition("push-left")}
                    >
                        <AccountTile account={look} size="sm" />
                        <span className="max-w-40 truncate">{name}</span>
                        <span className="dash-figure font-app-mono shrink-0">{figure}</span>
                    </Link>
                ))}
                {hidden > 0 ? (
                    <Link className={`${LINK} shrink-0`} to="/accounts" viewTransition={viewTransition("push-left")}>
                        {copy.more({ count: String(hidden) })}
                    </Link>
                ) : null}
            </div>
        </section>
    );
}
