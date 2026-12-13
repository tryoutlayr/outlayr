import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowDownLeft01Icon from "@hugeicons/core-free-icons/ArrowDownLeft01Icon";
import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import BalanceScaleIcon from "@hugeicons/core-free-icons/BalanceScaleIcon";
import Calendar01Icon from "@hugeicons/core-free-icons/Calendar01Icon";
import Calendar02Icon from "@hugeicons/core-free-icons/Calendar02Icon";
import Calendar03Icon from "@hugeicons/core-free-icons/Calendar03Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import CancelCircleIcon from "@hugeicons/core-free-icons/CancelCircleIcon";
import CreditCardIcon from "@hugeicons/core-free-icons/CreditCardIcon";
import DivideSignIcon from "@hugeicons/core-free-icons/DivideSignIcon";
import FilterResetIcon from "@hugeicons/core-free-icons/FilterResetIcon";
import GridIcon from "@hugeicons/core-free-icons/GridIcon";
import HierarchyIcon from "@hugeicons/core-free-icons/HierarchyIcon";
import Store01Icon from "@hugeicons/core-free-icons/Store01Icon";
import Tag01Icon from "@hugeicons/core-free-icons/Tag01Icon";
import { Button } from "panelui-web/button";
import { Menu } from "panelui-web/menu";
import type { ReactNode } from "react";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { MenuContent, MenuSubContent } from "@/components/ui/menu-content";
import { shiftPeriodKey } from "@/lib/dashboard-series-period";

import type { Definition, ReportRange } from "./model";
import { spanOf } from "./model";
import type { Dimension, Grouping, Measure, Span } from "./options";
import type { ReportsPatch } from "./search";
import { searchOf } from "./search";
import type { ReportWords } from "./words";

type Icon = Parameters<typeof Glyph>[0]["icon"];

const DIMENSION_ICONS = {
    account: CreditCardIcon,
    category: Tag01Icon,
    merchant: Store01Icon,
    subcategory: HierarchyIcon,
    tag: GridIcon,
} as const satisfies Record<Dimension, Icon>;

const GROUPING_ICONS = {
    month: Calendar03Icon,
    none: CancelCircleIcon,
    quarter: Calendar03Icon,
    week: Calendar01Icon,
    year: Calendar02Icon,
} as const satisfies Record<Grouping, Icon>;

const MEASURE_ICONS = {
    average: DivideSignIcon,
    count: GridIcon,
    income: ArrowDownLeft01Icon,
    net: BalanceScaleIcon,
    spending: ArrowUpRight01Icon,
} as const satisfies Record<Measure, Icon>;

const DIMENSION_ORDER = [
    "category",
    "subcategory",
    "merchant",
    "tag",
    "account",
] as const satisfies readonly Dimension[];
const GROUPING_ORDER = ["week", "month", "quarter", "year", "none"] as const satisfies readonly Grouping[];
const MEASURE_ORDER = ["spending", "income", "net", "count", "average"] as const satisfies readonly Measure[];

export const dimensionIcon = (dimension: Dimension) => DIMENSION_ICONS[dimension];

const LABEL = "text-muted-foreground text-app-caption font-medium";
const TRIGGER =
    "border-input bg-background text-foreground hover:bg-accent data-[popup-open]:bg-muted data-[popup-open]:border-app-strong flex min-h-app-control h-auto w-full items-center gap-2 rounded-app-sm border px-2.5 py-1.5 text-app-label font-medium whitespace-normal shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/40";
const VALUE = "min-w-0 flex-1 text-start leading-4 wrap-break-word";
const RADIO = "data-[checked]:bg-muted [&_svg]:text-app-tint";
const LIST = "max-h-72 overflow-y-auto";
const CAPTION = "text-muted-foreground px-2 pt-1.5 pb-0.5 text-app-caption leading-4";
const CHEVRON = <Glyph className="text-muted-foreground shrink-0" icon={ArrowDown01Icon} size={14} />;

function Field({ children, label }: { children: ReactNode; label: ReactNode }) {
    return (
        <div className="flex min-w-0 flex-col gap-1.5">
            <span className={LABEL}>{label}</span>
            {children}
        </div>
    );
}

function Face({ icon, name }: { icon: Icon; name: ReactNode }) {
    return (
        <>
            <Glyph className="text-muted-foreground shrink-0" icon={icon} size={14} />
            <span className={VALUE}>{name}</span>
            {CHEVRON}
        </>
    );
}

interface Choice<Value extends string> {
    divider?: boolean;
    icon: Icon;
    name: string;
    value: Value;
}

interface ChoiceFieldProps<Value extends string> {
    caption: ReactNode;
    choices: readonly Choice<Value>[];
    onChange: (value: Value) => void;
    value: Value;
    width: string;
}

function ChoiceField<Value extends string>({ caption, choices, onChange, value, width }: ChoiceFieldProps<Value>) {
    const shown = choices.find((choice) => choice.value === value);
    return (
        <Field label={caption}>
            <Menu>
                <Menu.Trigger render={<Button className={TRIGGER} variant="outline" />}>
                    <span className="sr-only">{caption} </span>
                    <Face icon={shown?.icon ?? GridIcon} name={shown?.name ?? ""} />
                </Menu.Trigger>
                <MenuContent align="start" className={width} sideOffset={6}>
                    <div className={CAPTION}>{caption}</div>
                    <Menu.RadioGroup
                        onValueChange={(next) => {
                            const picked = choices.find((choice) => choice.value === next);
                            if (picked) {
                                onChange(picked.value);
                            }
                        }}
                        value={value}
                    >
                        {choices.map((choice) => (
                            <div key={choice.value}>
                                {choice.divider ? <Menu.Separator /> : null}
                                <Menu.RadioItem className={RADIO} closeOnClick value={choice.value}>
                                    <Glyph icon={choice.icon} size={16} />
                                    {choice.name}
                                </Menu.RadioItem>
                            </div>
                        ))}
                    </Menu.RadioGroup>
                </MenuContent>
            </Menu>
        </Field>
    );
}

interface RangeFieldProps {
    bounds: { current: string; earliest: string };
    range: ReportRange;
    onChange: (range: ReportRange) => void;
    words: ReportWords;
}

function monthsBetween(earliest: string, current: string) {
    const months: string[] = [];
    for (let month = current; month >= earliest; month = shiftPeriodKey(month, -1)) {
        months.push(month);
    }
    return months;
}

function RangeField({ bounds, onChange, range, words }: RangeFieldProps) {
    const { copy } = words;
    const span = spanOf(range, bounds.current);
    const year = Number(bounds.current.slice(0, 4));
    const months = monthsBetween(bounds.earliest, bounds.current);
    const presets: { name: string; range: ReportRange }[] = [
        { name: copy.range.last({ count: "3" }).value, range: { last: 3 } },
        { name: copy.range.last({ count: "6" }).value, range: { last: 6 } },
        { name: copy.range.last({ count: "12" }).value, range: { last: 12 } },
        { name: copy.range.thisYear.value, range: { from: `${year}-01`, to: `${year}-12` } },
        { name: copy.range.lastYear.value, range: { from: `${year - 1}-01`, to: `${year - 1}-12` } },
        { name: copy.range.allTime.value, range: { from: bounds.earliest, to: bounds.current } },
    ];
    const edge = (side: keyof Span, label: string) => (
        <Menu.Sub>
            <Menu.SubTrigger end={<span className="dash-figure text-app-caption">{words.fmt.month(span[side])}</span>}>
                {label}
            </Menu.SubTrigger>
            <MenuSubContent className="w-60">
                <Menu.RadioGroup
                    onValueChange={(next) => {
                        const from = side === "from" ? next : span.from;
                        const to = side === "to" ? next : span.to;
                        onChange(from <= to ? { from, to } : { from: next, to: next });
                    }}
                    value={span[side]}
                >
                    {months.map((month) => (
                        <Menu.RadioItem className={RADIO} closeOnClick key={month} value={month}>
                            {words.rangeName({ from: month, to: month })}
                        </Menu.RadioItem>
                    ))}
                </Menu.RadioGroup>
            </MenuSubContent>
        </Menu.Sub>
    );
    return (
        <Field label={copy.range.label}>
            <Menu>
                <Menu.Trigger render={<Button className={TRIGGER} variant="outline" />}>
                    <span className="sr-only">{copy.range.label} </span>
                    <Face icon={Calendar03Icon} name={words.rangeName(span)} />
                </Menu.Trigger>
                <MenuContent align="start" className="w-60" sideOffset={6}>
                    {presets.map((preset) => (
                        <Menu.Item key={preset.name} onClick={() => onChange(preset.range)}>
                            {preset.name}
                        </Menu.Item>
                    ))}
                    <Menu.Separator />
                    {edge("from", copy.range.from.value)}
                    {edge("to", copy.range.to.value)}
                </MenuContent>
            </Menu>
        </Field>
    );
}

interface AccountsFieldProps {
    accounts: readonly { id: string; name: string }[];
    chosen: readonly string[];
    onChange: (ids: string[]) => void;
    words: ReportWords;
}

function AccountsField({ accounts, chosen, onChange, words }: AccountsFieldProps) {
    const { copy } = words;
    const first = accounts.find((account) => account.id === chosen[0]);
    let name: string = copy.accounts.all.value;
    if (chosen.length === 1 && first) {
        ({ name } = first);
    } else if (chosen.length > 1) {
        name = copy.accounts.count({ count: chosen.length }).value;
    }
    return (
        <Field label={copy.accounts.label}>
            <Menu>
                <Menu.Trigger render={<Button className={TRIGGER} variant="outline" />}>
                    <span className="sr-only">{copy.accounts.label} </span>
                    <Face icon={CreditCardIcon} name={name} />
                </Menu.Trigger>
                <MenuContent align="start" className="w-60" sideOffset={6}>
                    <Menu.Item closeOnClick={false} onClick={() => onChange([])}>
                        {copy.accounts.all}
                    </Menu.Item>
                    <Menu.Separator />
                    <div className={LIST}>
                        {accounts.map((account) => (
                            <Menu.CheckboxItem
                                checked={chosen.includes(account.id)}
                                key={account.id}
                                onCheckedChange={(on) =>
                                    onChange(on ? [...chosen, account.id] : chosen.filter((id) => id !== account.id))
                                }
                            >
                                <span className="min-w-0 truncate">{account.name}</span>
                            </Menu.CheckboxItem>
                        ))}
                    </div>
                </MenuContent>
            </Menu>
        </Field>
    );
}

export interface TagChoice {
    id: string;
    name: string;
}

interface FilterFieldProps {
    chosen: readonly string[];
    onChange: (ids: string[]) => void;
    tags: readonly TagChoice[];
    words: ReportWords;
}

function FilterField({ chosen, onChange, tags, words }: FilterFieldProps) {
    const { copy } = words;
    return (
        <Field label={copy.chips.tags}>
            <Menu>
                <Menu.Trigger render={<Button className={TRIGGER} variant="outline" />}>
                    <span className="sr-only">{copy.chips.tags} </span>
                    <Face icon={Add01Icon} name={copy.chips.filter} />
                </Menu.Trigger>
                <MenuContent align="start" className="w-60" sideOffset={6}>
                    <div className={CAPTION}>{copy.chips.tags}</div>
                    {tags.length === 0 ? (
                        <p className="text-muted-foreground text-app-label px-2 py-1.5">{copy.chips.tagsNone}</p>
                    ) : (
                        <div className={LIST}>
                            {tags.map((tag) => (
                                <Menu.CheckboxItem
                                    checked={chosen.includes(tag.id)}
                                    key={tag.id}
                                    onCheckedChange={(on) =>
                                        onChange(on ? [...chosen, tag.id] : chosen.filter((id) => id !== tag.id))
                                    }
                                >
                                    <Glyph icon={GridIcon} size={16} />
                                    {tag.name}
                                </Menu.CheckboxItem>
                            ))}
                        </div>
                    )}
                </MenuContent>
            </Menu>
        </Field>
    );
}

export interface ReportBuilderProps {
    accounts: readonly { id: string; name: string }[];
    bounds: { current: string; earliest: string };
    definition: Definition;
    menu?: ReactNode;
    onAccounts: (ids: string[]) => void;
    onPatch: (patch: ReportsPatch) => void;
    onReset: () => void;
    tags: readonly TagChoice[];
    words: ReportWords;
}

/** The sentence a report is built from, in the column that stands beside its results. */
export function ReportBuilder({
    accounts,
    bounds,
    definition,
    menu,
    onAccounts,
    onPatch,
    onReset,
    tags,
    words,
}: ReportBuilderProps) {
    const { copy } = words;
    const change = (next: Partial<Definition>) => onPatch(searchOf({ ...definition, ...next }));
    const dimensions = DIMENSION_ORDER.map((value) => ({
        icon: DIMENSION_ICONS[value],
        name: copy.dimensions[value].value,
        value,
    }));
    const groupings = GROUPING_ORDER.map((value) => ({
        divider: value === "none",
        icon: GROUPING_ICONS[value],
        name: copy.groupings[value].name.value,
        value,
    }));
    const measures = MEASURE_ORDER.map((value) => ({
        divider: value === "count",
        icon: MEASURE_ICONS[value],
        name: copy.measures[value].value,
        value,
    }));
    const chosenTags = tags.filter((tag) => definition.tags.includes(tag.id));
    return (
        <section
            className="border-border bg-card rounded-app-lg app-rise-in min-w-0 border"
            aria-label={copy.builder.title.value}
        >
            <header className="border-border flex min-h-11 items-center gap-2 border-b px-4">
                <h2 className="text-app-body min-w-0 font-medium">{copy.builder.title}</h2>
                {menu ? <div className="ms-auto flex shrink-0 items-center">{menu}</div> : null}
            </header>
            <div className="flex flex-col gap-4 p-4">
                <ChoiceField
                    caption={copy.chips.measure}
                    choices={measures}
                    onChange={(measure) => change({ measure })}
                    value={definition.measure}
                    width="w-67.5"
                />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-1">
                    <ChoiceField
                        caption={copy.chips.rows}
                        choices={dimensions}
                        onChange={(rows) => change({ rows })}
                        value={definition.rows}
                        width="w-62.5"
                    />
                    <ChoiceField
                        caption={copy.chips.columns}
                        choices={groupings}
                        onChange={(columns) => change({ columns })}
                        value={definition.columns}
                        width="w-60"
                    />
                </div>
                <RangeField
                    bounds={bounds}
                    onChange={(range) => change({ range })}
                    range={definition.range}
                    words={words}
                />
                <AccountsField accounts={accounts} chosen={definition.accounts} onChange={onAccounts} words={words} />
                <FilterField
                    chosen={definition.tags}
                    onChange={(next) => change({ tags: next })}
                    tags={tags}
                    words={words}
                />
                {chosenTags.length === 0 ? null : (
                    <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
                        {chosenTags.map((tag) => (
                            <li className="max-w-full min-w-0" key={tag.id}>
                                <span className="bg-app-fill border-border text-app-label rounded-app-xs inline-flex h-auto min-h-6 max-w-full items-center gap-1 border py-1 ps-2 pe-1">
                                    <span className="min-w-0 wrap-break-word">{tag.name}</span>
                                    <button
                                        aria-label={copy.chips.removeTag({ name: tag.name }).value}
                                        className="text-muted-foreground hover:bg-app-hover hover:text-foreground focus-visible:ring-ring rounded-app-xs grid size-5 shrink-0 place-items-center outline-none focus-visible:ring-2"
                                        onClick={() => change({ tags: definition.tags.filter((id) => id !== tag.id) })}
                                        type="button"
                                    >
                                        <Glyph icon={Cancel01Icon} size={12} />
                                    </button>
                                </span>
                            </li>
                        ))}
                    </ul>
                )}
                <div className="border-border border-t pt-3">
                    <Button className="w-full" onClick={onReset} size="sm" variant="outline">
                        <Glyph icon={FilterResetIcon} size={14} />
                        {copy.builder.reset}
                    </Button>
                </div>
            </div>
        </section>
    );
}
