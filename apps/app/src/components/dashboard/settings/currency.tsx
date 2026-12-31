import AlertCircleIcon from "@hugeicons/core-free-icons/AlertCircleIcon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import StarIcon from "@hugeicons/core-free-icons/StarIcon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { PICKABLE_CURRENCY_CODES } from "@outlayr/money/catalog";
import { currencyDisplayFor } from "@outlayr/money/currency";
import {
    FAVOURITE_CURRENCY_LIMIT,
    isFavourite,
    parseFavourites,
    serialiseFavourites,
    toggleFavourite,
} from "@outlayr/money/favourite-currencies";
import { useOnChange } from "@outlayr/shared/lifecycle";
import { useContext, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogClose, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { flowMotion } from "@/components/ui/flow-motion";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LedgerSettingsContext, useDisplayFormat, useMeta } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

import { CurrencyConverter } from "./currency-converter";
import { crossRate, formatRate, usdRates } from "./currency-rates";
import { SettingsDialogContent } from "./dialog-content";
import { SettingsDialogFooter } from "./dialog-footer";
import { instantStatusText, useInstantSetting } from "./instant-save";
import { SectionHead, SettingRow, SettingsSection } from "./parts";
import { SETTING_FIELD_IDS } from "./registry";

const SAMPLE_AMOUNT = 1284;
const PAGE = "flex min-w-0 flex-col gap-6 pb-8 max-sm:gap-5";
const SELECTED =
    "bg-[color-mix(in_oklab,var(--color-app-ink)_11%,var(--color-app-float))] shadow-(--shadow-app-segment)";

type Accounts = ReturnType<typeof useDashboard>["overview"]["balances"]["accounts"];

const normalize = (value: string) =>
    value
        .normalize("NFD")
        .replaceAll(/[\u0300-\u036F]/gu, "")
        .toLocaleLowerCase();

export function Currency() {
    const copy = useIntlayer("dashboard-settings");
    const { currency } = useContext(LedgerSettingsContext);
    const { money } = useDisplayFormat();
    const { overview, ledger } = useDashboard();
    const { accounts, net } = overview.balances;
    const { currency: text, frame } = copy;
    const meta = useMeta();
    const mainInstant = useInstantSetting("currency", currency, (next) => ({
        currency: next,
        currencyChosen: "true",
    }));
    const code = mainInstant.value || currency;
    const main = currencyDisplayFor(code);
    const favoritesInstant = useInstantSetting("favouriteCurrencies", meta.get("favouriteCurrencies") ?? "");
    const stored = parseFavourites(favoritesInstant.value === "" ? null : favoritesInstant.value);
    const favourites = stored.filter((each) => each !== code);
    const { latest, rate } = usdRates(ledger.books.exchangeRates);
    const toggle = (target: string) => {
        favoritesInstant.set(serialiseFavourites(toggleFavourite(stored, target)));
    };
    return (
        <div className={PAGE} ref={flowMotion}>
            <SectionHead title={copy.sections.currency} />
            <SettingsSection title={text.main}>
                <SettingRow
                    field={SETTING_FIELD_IDS.currencyMain}
                    hint={main.name}
                    label={code}
                    restoring={mainInstant.restoring}
                    status={instantStatusText(mainInstant.status, frame.saving.value, frame.saved.value)}
                >
                    <CurrencyDialog
                        action={(value) => text.use({ code: value }).value}
                        initial={code}
                        label={text.main.value}
                        mode="native"
                        onPick={(value) => mainInstant.set(value)}
                        onToggle={toggle}
                        stored={stored}
                        trigger={
                            <Button data-setting-control="" size="sm" variant="outline">
                                {text.change}
                            </Button>
                        }
                    />
                </SettingRow>
                <SettingRow label={text.format}>
                    <span className="text-app-body font-app-mono tabular-nums">{money(SAMPLE_AMOUNT, code)}</span>
                </SettingRow>
                <SettingRow hint={text.totalsHint} label={text.totals} />
            </SettingsSection>
            <AccountsSection accounts={accounts} currency={ledger.currency} net={net} />
            <CurrencyConverter codes={[code, ...favourites]} rate={rate} />
            <FavouritesSection
                currency={code}
                favourites={favourites}
                latest={latest}
                onToggle={toggle}
                rate={rate}
                restoring={favoritesInstant.restoring}
                status={favoritesInstant.status}
                stored={stored}
            />
        </div>
    );
}

function AccountsSection({ accounts, currency, net }: { accounts: Accounts; currency: string; net: number }) {
    const { currency: text } = useIntlayer("dashboard-settings");
    const accountsCopy = useIntlayer("dashboard-accounts");
    const { open } = useAccountFlows();
    const { money } = useDisplayFormat();
    return (
        <SettingsSection
            action={
                <span className="text-app-muted text-app-label font-app-mono tabular-nums">{money(net, currency)}</span>
            }
            field={SETTING_FIELD_IDS.currencyAccounts}
            title={text.byCurrency}
        >
            {accounts.length === 0 ? (
                <div className="flex flex-col items-center gap-3 py-8 text-center">
                    <p className="text-app-body font-medium">{text.noAccounts}</p>
                    <Button
                        data-setting-control=""
                        onClick={() => open({ kind: "create", type: "bank" })}
                        size="sm"
                        variant="outline"
                    >
                        {accountsCopy.actions.addAccount}
                    </Button>
                </div>
            ) : (
                <Table aria-label={text.byCurrency.value}>
                    <TableHeader>
                        <TableRow className="hover:bg-transparent">
                            <TableHead className="ps-0">{text.account}</TableHead>
                            <TableHead>{text.currencyColumn}</TableHead>
                            <TableHead align="end" className="pe-0">
                                {text.balance}
                            </TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {accounts.map((each, index) => (
                            <TableRow key={`${each.name}-${index}`}>
                                <TableCell className="max-w-56 min-w-28 ps-0 font-medium wrap-anywhere">
                                    {each.name}
                                </TableCell>
                                <TableCell className="text-app-muted">{each.currency}</TableCell>
                                <TableCell align="end" className="pe-0 whitespace-nowrap" numeric>
                                    {money(each.balance, each.currency)}
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            )}
        </SettingsSection>
    );
}

function FavouritesSection({
    currency,
    favourites,
    latest,
    onToggle,
    rate,
    restoring,
    status,
    stored,
}: {
    currency: string;
    favourites: readonly string[];
    latest: string;
    onToggle: (code: string) => void;
    rate: (code: string) => number | null;
    restoring: boolean;
    status: "idle" | "saved" | "saving" | "restored";
    stored: readonly string[];
}) {
    const full = useIntlayer("dashboard-settings");
    const { currency: text, frame } = full;
    const date = useDateFormat();
    const { locale } = useLocale();
    const atLimit = stored.length >= FAVOURITE_CURRENCY_LIMIT;
    const statusText = instantStatusText(status, frame.saving.value, frame.saved.value);
    const add = (variant: "ghost" | "outline") => (
        <CurrencyDialog
            action={(code) => text.addCode({ code }).value}
            initial={null}
            label={text.favourites.value}
            mode="favorite"
            onPick={(code) => {
                if (!isFavourite(stored, code)) {
                    onToggle(code);
                }
            }}
            onToggle={onToggle}
            stored={stored}
            trigger={
                <Button data-setting-control="" size="sm" variant={variant}>
                    {text.add}
                </Button>
            }
        />
    );
    let action: ReactNode;
    if (favourites.length === 0) {
        action = undefined;
    } else if (atLimit) {
        action = (
            <div className="flex items-center gap-2">
                <span
                    aria-atomic="true"
                    aria-live="polite"
                    className="app-settings-status text-app-caption text-app-muted"
                >
                    {statusText}
                </span>
                <span className="text-app-muted text-app-label font-app-mono tabular-nums">
                    {text.favouritesCount({
                        count: String(stored.length),
                        limit: String(FAVOURITE_CURRENCY_LIMIT),
                    })}
                </span>
            </div>
        );
    } else {
        action = (
            <div className="flex items-center gap-2">
                <span
                    aria-atomic="true"
                    aria-live="polite"
                    className="app-settings-status text-app-caption text-app-muted"
                >
                    {statusText}
                </span>
                {latest ? (
                    <span className="text-app-muted text-app-label">{text.rateDate({ date: date.day(latest) })}</span>
                ) : null}
                {add("ghost")}
            </div>
        );
    }
    return (
        <SettingsSection action={action} field={SETTING_FIELD_IDS.currencyFavorites} title={text.favourites}>
            {favourites.length === 0 ? (
                <div
                    className="flex flex-col items-center gap-3 py-8 text-center"
                    data-restoring={restoring || undefined}
                >
                    <p className="text-app-body font-medium">{text.noFavorites}</p>
                    {atLimit ? (
                        <span className="text-app-muted text-app-label font-app-mono tabular-nums">
                            {text.favouritesCount({
                                count: String(stored.length),
                                limit: String(FAVOURITE_CURRENCY_LIMIT),
                            })}
                        </span>
                    ) : (
                        add("outline")
                    )}
                </div>
            ) : (
                favourites.map((code) => {
                    const value = crossRate(rate, currency, code);
                    return (
                        <SettingRow
                            key={code}
                            label={`${code} · ${currencyDisplayFor(code).name}`}
                            restoring={restoring}
                        >
                            {atLimit ? (
                                <Button
                                    data-setting-control=""
                                    onClick={() => onToggle(code)}
                                    size="sm"
                                    variant="ghost"
                                >
                                    {text.remove}
                                </Button>
                            ) : (
                                <span className="text-app-body font-app-mono tabular-nums">
                                    {value === null ? text.noRate : formatRate(value, locale)}
                                </span>
                            )}
                        </SettingRow>
                    );
                })
            )}
        </SettingsSection>
    );
}

function DialogRow({
    code,
    name,
    onSelect,
    selected,
    trailing,
}: {
    code: string;
    name: string;
    onSelect?: () => void;
    selected: boolean;
    trailing?: ReactNode;
}) {
    const content = (
        <>
            <span className="text-app-body text-app-ink w-11 shrink-0 font-medium">{code}</span>
            <span className="text-app-muted text-app-body min-w-0 flex-1 wrap-anywhere">{name}</span>
            {selected ? <HugeiconsIcon className="text-app-ink shrink-0" icon={Tick02Icon} size={16} /> : null}
        </>
    );
    return (
        <div className="border-app-rule flex min-h-11 items-center gap-2 border-b py-1 last:border-b-0">
            {onSelect === undefined ? (
                <div className="flex min-w-0 flex-1 items-center gap-3 px-1">{content}</div>
            ) : (
                <button
                    className={cn(
                        "hover:bg-app-hover focus-visible:bg-app-hover focus-visible:ring-app-tint/25 rounded-app-sm flex min-h-11 min-w-0 flex-1 items-center gap-3 px-1 text-left outline-none focus-visible:ring-2",
                        selected && SELECTED
                    )}
                    onClick={onSelect}
                    type="button"
                >
                    {content}
                </button>
            )}
            {trailing}
        </div>
    );
}

function CurrencyDialog({
    action,
    initial,
    label,
    mode,
    onPick,
    onToggle,
    stored,
    trigger,
}: {
    action: (code: string) => string;
    initial: string | null;
    label: string;
    mode: "favorite" | "native";
    onPick: (code: string) => void;
    onToggle: (code: string) => void;
    stored: readonly string[];
    trigger: ReactElement;
}) {
    const full = useIntlayer("dashboard-settings");
    const { account, currency: text, frame } = full;
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const [picked, setPicked] = useState<string | null>(null);
    useOnChange([open], ([next]) => {
        if (next) {
            setQuery("");
            setPicked(null);
        }
        return undefined;
    });
    const needle = normalize(query.trim());
    const matches = (code: string) => {
        if (needle === "") {
            return true;
        }
        const { name } = currencyDisplayFor(code);
        return normalize(`${code} ${name}`).includes(needle);
    };
    const favoriteRows = stored.filter(matches);
    const otherRows = PICKABLE_CURRENCY_CODES.filter((each) => !stored.includes(each) && matches(each));
    const noMatches = needle !== "" && favoriteRows.length === 0 && otherRows.length === 0;
    const choose = (code: string) => {
        onPick(code);
        setOpen(false);
    };
    return (
        <Dialog onOpenChange={setOpen} open={open}>
            <DialogTrigger render={trigger} />
            <SettingsDialogContent className="sm:max-w-md">
                <DialogHeader>
                    <DialogTitle>{label}</DialogTitle>
                </DialogHeader>
                <DialogBody>
                    <InputGroup variant="spaced" className="h-10">
                        <InputGroupAddon>
                            <HugeiconsIcon icon={Search01Icon} size={16} />
                        </InputGroupAddon>
                        <InputGroupInput
                            aria-label={text.search.value}
                            autoFocus
                            className="max-sm:text-base"
                            onChange={(event) => setQuery(event.target.value)}
                            placeholder={text.search.value}
                            value={query}
                        />
                    </InputGroup>
                    {noMatches ? (
                        <div className="flex items-center gap-2 py-2">
                            <HugeiconsIcon className="text-app-warn shrink-0" icon={AlertCircleIcon} size={16} />
                            <span className="text-app-body min-w-0 flex-1 wrap-anywhere">{text.none}</span>
                            <Button onClick={() => setQuery("")} size="sm" variant="outline">
                                {frame.clearHint}
                            </Button>
                        </div>
                    ) : (
                        <div className="flex flex-col gap-4">
                            {favoriteRows.length > 0 ? (
                                <div className="flex flex-col">
                                    <div className="border-app-rule flex min-h-10 items-center gap-2 border-b">
                                        <span className="text-app-title min-w-0 flex-1 font-semibold">
                                            {text.favourites}
                                        </span>
                                        <span className="text-app-muted text-app-label font-app-mono tabular-nums">
                                            {text.favouritesCount({
                                                count: String(stored.length),
                                                limit: String(FAVOURITE_CURRENCY_LIMIT),
                                            })}
                                        </span>
                                    </div>
                                    {favoriteRows.map((code) => {
                                        const favorite = isFavourite(stored, code);
                                        return (
                                            <DialogRow
                                                code={code}
                                                key={code}
                                                name={currencyDisplayFor(code).name}
                                                onSelect={mode === "native" ? () => choose(code) : undefined}
                                                selected={mode === "native" && initial === code}
                                                trailing={
                                                    mode === "favorite" ? (
                                                        <Button
                                                            aria-label={text.toggleFavourite({ code }).value}
                                                            aria-pressed={favorite}
                                                            onClick={() => onToggle(code)}
                                                            size="icon-sm"
                                                            variant="ghost"
                                                        >
                                                            <HugeiconsIcon
                                                                className={favorite ? "text-app-ink" : "text-app-muted"}
                                                                icon={StarIcon}
                                                                size={16}
                                                            />
                                                        </Button>
                                                    ) : null
                                                }
                                            />
                                        );
                                    })}
                                </div>
                            ) : null}
                            {otherRows.length > 0 ? (
                                <div className="flex flex-col">
                                    <div className="border-app-rule flex min-h-10 items-center gap-2 border-b">
                                        <span className="text-app-title min-w-0 flex-1 font-semibold">{text.all}</span>
                                        {stored.length >= FAVOURITE_CURRENCY_LIMIT ? (
                                            <span className="text-app-muted text-app-label font-app-mono tabular-nums">
                                                {text.favouritesFull({ limit: String(FAVOURITE_CURRENCY_LIMIT) })}
                                            </span>
                                        ) : null}
                                    </div>
                                    {otherRows.map((code) => {
                                        const selected = mode === "native" ? initial === code : picked === code;
                                        return (
                                            <DialogRow
                                                code={code}
                                                key={code}
                                                name={currencyDisplayFor(code).name}
                                                onSelect={() => {
                                                    if (mode === "native") {
                                                        choose(code);
                                                    } else {
                                                        setPicked(code);
                                                    }
                                                }}
                                                selected={selected}
                                            />
                                        );
                                    })}
                                </div>
                            ) : null}
                        </div>
                    )}
                </DialogBody>
                {mode === "favorite" ? (
                    <SettingsDialogFooter>
                        {noMatches ? (
                            <DialogClose render={<Button className="h-app-control!" variant="ghost" />}>
                                {text.done}
                            </DialogClose>
                        ) : (
                            <>
                                <DialogClose render={<Button className="h-app-control!" variant="ghost" />}>
                                    {account.cancel}
                                </DialogClose>
                                <Button
                                    variant="default"
                                    disabled={picked === null}
                                    onClick={() => {
                                        if (picked !== null) {
                                            choose(picked);
                                        }
                                    }}
                                >
                                    {picked === null ? text.add : action(picked)}
                                </Button>
                            </>
                        )}
                    </SettingsDialogFooter>
                ) : null}
            </SettingsDialogContent>
        </Dialog>
    );
}
