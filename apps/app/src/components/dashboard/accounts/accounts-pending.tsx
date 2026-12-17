import { useLocation } from "@tanstack/react-router";
import { useIntlayer } from "react-intlayer";

import { Sampled, useSample } from "@/components/dashboard/shell/sampled";
import { Skeleton } from "@/components/ui/skeleton";
import { useViewport } from "@/lib/viewport";

import { AccountDetail } from "./account-detail";
import { NetWorthScreen } from "./net-worth";
import { ReorderAccounts } from "./reorder";

const DETAIL = /^\/accounts\/(?!reorder)[^/]+/u;
const NET_WORTH = /^\/accounts\/net-worth/u;
function Block({ className }: { className: string }) {
    return <Skeleton aria-hidden className={className} />;
}

function StaticRow({ width }: { width: string }) {
    return (
        <div className="flex h-18 items-center gap-2.5 border-b">
            <Block className="rounded-app-sm size-[26px] shrink-0" />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <Block className={`h-3.5 ${width}`} />
                <Block className="h-3 w-16" />
            </div>
            <Block className="h-3.5 w-20" />
        </div>
    );
}

function AccountsListPending() {
    const { loadingLabel } = useIntlayer("dashboard");
    const phone = useViewport({ below: 40 });
    const books = phone
        ? [{ first: "w-24", second: "w-20" }]
        : [
              { first: "w-24", second: "w-20" },
              { first: "w-20", second: "w-16" },
              { first: "w-28", second: "w-24" },
          ];
    return (
        <main aria-busy aria-label={loadingLabel.value} className="@container min-h-dvh min-w-0 px-4 pb-6 sm:px-6">
            <div className="flex min-h-dvh min-w-0 flex-col">
                <div className="flex min-h-16 items-center gap-2 border-b py-3">
                    <Block className="h-6 w-28" />
                    <div className="ms-auto flex items-center gap-2">
                        <Block className="rounded-app-sm hidden h-8 w-18 sm:block" />
                        <Block className="rounded-app-sm hidden h-8 w-18 sm:block" />
                        <Block className="rounded-app-sm size-8" />
                        <Block className="rounded-app-sm h-9 w-28" />
                    </div>
                </div>
                {phone ? (
                    <div className="grid grid-cols-2 gap-4 border-b py-4">
                        {["w-18", "w-24"].map((width, index) => (
                            <div className="grid min-w-0 gap-1.5" key={index}>
                                <Block className={`h-3.5 ${width}`} />
                                <Block className="mt-1 h-6 w-24 max-w-full" />
                                <Block className="mt-1 h-3 w-20" />
                            </div>
                        ))}
                    </div>
                ) : (
                    <div className="[&>*+*]:border-app-rule [&>*+*]:pl-app-gutter grid grid-cols-4 border-b py-5.5 [&>*+*]:border-l">
                        {["w-18", "w-24", "w-24", "w-24"].map((width, index) => (
                            <div className="grid min-w-0 gap-1.5" key={index}>
                                <Block className={`h-3.5 ${width}`} />
                                <Block className="mt-1 h-7 w-28 max-w-full" />
                                <Block className="mt-1 h-3 w-20" />
                            </div>
                        ))}
                    </div>
                )}
                <div className="mb-5.5 flex min-h-11 items-center justify-between gap-3 border-b">
                    <div className="flex items-center gap-5">
                        <Block className="h-4 w-12" />
                        <Block className="h-4 w-16" />
                    </div>
                    <Block className="rounded-app-sm h-8 w-28" />
                </div>
                <div className="divide-app-rule grid min-w-0 grid-cols-1 gap-8 @[64rem]:grid-cols-3 @[64rem]:gap-0 @[64rem]:divide-x">
                    {books.map((book) => (
                        <div className="min-w-0 @[64rem]:px-6" key={book.first}>
                            <div className="flex items-center justify-between">
                                <Block className="h-4 w-24" />
                                <Block className="h-3 w-8" />
                            </div>
                            <div className="mt-3 border-b pb-4">
                                <Block className="h-7 w-28" />
                                <Block className="mt-2 h-3 w-24" />
                            </div>
                            <div className="mt-2 border-b">
                                <Block className="mt-3 mb-2 h-4 w-20" />
                            </div>
                            <StaticRow width={book.first} />
                            <StaticRow width={book.second} />
                        </div>
                    ))}
                </div>
            </div>
        </main>
    );
}

function screenFor(path: string, sampleId: string | undefined) {
    if (path === "/accounts/reorder") {
        return <ReorderAccounts />;
    }
    if (NET_WORTH.test(path)) {
        return <NetWorthScreen />;
    }
    return DETAIL.test(path) && sampleId ? <AccountDetail accountId={sampleId} /> : null;
}

export function AccountsPending() {
    const { loadingLabel } = useIntlayer("dashboard");
    const sample = useSample();
    const path = useLocation({ select: (location) => location.pathname });
    const [first] = sample.ledger.books.accounts;
    if (path === "/accounts" || path === "/accounts/") {
        return <AccountsListPending />;
    }
    const screen = screenFor(path, first?.localId);
    return screen === null ? (
        <AccountsListPending />
    ) : (
        <Sampled label={loadingLabel.value} sample={sample}>
            {screen}
        </Sampled>
    );
}
