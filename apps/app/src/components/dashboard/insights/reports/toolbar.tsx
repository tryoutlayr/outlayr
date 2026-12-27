import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import { useState } from "react";
import type { ReactNode } from "react";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { highlightList } from "@/components/ui/popup-motion";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { TextField } from "@/components/ui/text-field";
import { shiftPeriodKey } from "@/lib/dashboard-series-period";
import { cn } from "@/lib/utils";

import type { Definition, ReportRange } from "./model";
import { spanOf } from "./model";
import type { Dimension, Grouping, Measure } from "./options";
import type { ReportsPatch } from "./search";
import { searchOf } from "./search";
import type { ReportWords } from "./words";

const DIMENSION_ORDER = [
    "category",
    "subcategory",
    "merchant",
    "tag",
    "account",
] as const satisfies readonly Dimension[];
const GROUPING_ORDER = ["week", "month", "quarter", "year", "none"] as const satisfies readonly Grouping[];
const MEASURE_ORDER = ["spending", "income", "net", "count", "average"] as const satisfies readonly Measure[];

const CHEVRON = <Glyph className="text-muted-foreground shrink-0" icon={ArrowDown01Icon} size={14} />;
const TRIGGER =
    "text-app-body text-app-ink hover:bg-app-hover data-popup-open:bg-app-hover h-8 max-w-full min-w-0 justify-end gap-1.5 rounded-app-xs px-2 py-0 font-normal whitespace-normal";
const SELECT_TRIGGER =
    "border-transparent bg-transparent shadow-none hover:bg-app-hover data-popup-open:bg-app-hover h-8 max-w-full min-w-0 gap-1.5 rounded-app-xs border-0 px-2 py-0 text-app-body font-normal text-app-ink focus-visible:ring-2 focus-visible:ring-ring/40 data-[size=default]:h-8 [&>span]:min-w-0 [&>span]:truncate";
const MENU_ITEM =
    "text-app-label text-app-ink hover:bg-app-highlight focus-visible:bg-app-highlight h-8 w-full justify-start gap-2 rounded-app-sm px-2 py-1.5 font-normal whitespace-normal";

function Row({ children, label }: { children: ReactNode; label: ReactNode }) {
    return (
        <div className="border-app-rule flex min-h-[52px] items-center justify-between gap-3 border-b last:border-b-0 max-md:min-h-11">
            <span className="text-app-body text-app-ink min-w-0 shrink-0">{label}</span>
            <div className="flex min-w-0 items-center justify-end">{children}</div>
        </div>
    );
}

interface Choice<Value extends string> {
    name: string;
    value: Value;
}

interface ChoiceFieldProps<Value extends string> {
    caption: string;
    choices: readonly Choice<Value>[];
    onChange: (value: Value) => void;
    value: Value;
}

function ChoiceField<Value extends string>({ caption, choices, onChange, value }: ChoiceFieldProps<Value>) {
    const shown = choices.find((choice) => choice.value === value)?.name ?? "";
    return (
        <Row label={caption}>
            <Select
                items={choices.map((choice) => ({ label: choice.name, value: choice.value }))}
                onValueChange={(next) => {
                    const picked = choices.find((choice) => choice.value === next);
                    if (picked) {
                        onChange(picked.value);
                    }
                }}
                value={value}
            >
                <SelectTrigger aria-label={caption} className={SELECT_TRIGGER}>
                    <SelectValue placeholder={shown}>{shown}</SelectValue>
                </SelectTrigger>
                <SelectContent align="end" className="max-h-72">
                    {choices.map((choice) => (
                        <SelectItem key={choice.value} value={choice.value}>
                            {choice.name}
                        </SelectItem>
                    ))}
                </SelectContent>
            </Select>
        </Row>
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
    const [open, setOpen] = useState(false);
    const [view, setView] = useState<"presets" | "from" | "to">("presets");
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
    const edge = (side: "from" | "to") => (
        <Button
            className={cn(MENU_ITEM, "justify-between")}
            onClick={() => setView(side)}
            size="sm"
            type="button"
            variant="ghost"
        >
            <span>{side === "from" ? copy.range.from : copy.range.to}</span>
            <span className="dash-figure text-muted-foreground text-app-caption">{words.fmt.month(span[side])}</span>
        </Button>
    );
    return (
        <Row label={copy.range.label}>
            <Popover
                onOpenChange={(next) => {
                    setOpen(next);
                    if (!next) {
                        setView("presets");
                    }
                }}
                open={open}
            >
                <PopoverTrigger
                    aria-label={copy.range.label.value}
                    render={<Button className={TRIGGER} size="sm" type="button" variant="ghost" />}
                >
                    <span className="max-w-48 min-w-0 truncate" title={words.rangeName(span)}>
                        {words.rangeName(span)}
                    </span>
                    {CHEVRON}
                </PopoverTrigger>
                <PopoverContent align="end" className="w-60" sideOffset={6}>
                    {view === "presets" ? (
                        <div ref={highlightList} data-buttons="all" className="flex flex-col">
                            {presets.map((preset) => (
                                <Button
                                    className={MENU_ITEM}
                                    key={preset.name}
                                    onClick={() => {
                                        onChange(preset.range);
                                        setOpen(false);
                                    }}
                                    size="sm"
                                    type="button"
                                    variant="ghost"
                                >
                                    {preset.name}
                                </Button>
                            ))}
                            <Separator className="bg-app-rule my-1" />
                            {edge("from")}
                            {edge("to")}
                        </div>
                    ) : (
                        <>
                            <div className="flex items-center gap-1 px-1 pb-1">
                                <Button
                                    aria-label={view === "from" ? copy.range.from.value : copy.range.to.value}
                                    onClick={() => setView("presets")}
                                    size="icon-sm"
                                    type="button"
                                    variant="ghost"
                                >
                                    <Glyph icon={ArrowLeft01Icon} size={14} />
                                </Button>
                                <span className="text-app-label font-medium">
                                    {view === "from" ? copy.range.from : copy.range.to}
                                </span>
                            </div>
                            <div
                                ref={highlightList}
                                data-buttons="all"
                                className="dash-menu-list max-h-64 overflow-y-auto"
                            >
                                {months.map((month) => (
                                    <Button
                                        aria-pressed={span[view] === month}
                                        className={cn(
                                            MENU_ITEM,
                                            "justify-start",
                                            span[view] === month ? "bg-app-highlight font-medium" : ""
                                        )}
                                        key={month}
                                        onClick={() => {
                                            const from = view === "from" ? month : span.from;
                                            const to = view === "to" ? month : span.to;
                                            onChange(from <= to ? { from, to } : { from: month, to: month });
                                            setOpen(false);
                                            setView("presets");
                                        }}
                                        size="sm"
                                        type="button"
                                        variant="ghost"
                                    >
                                        {words.rangeName({ from: month, to: month })}
                                    </Button>
                                ))}
                            </div>
                        </>
                    )}
                </PopoverContent>
            </Popover>
        </Row>
    );
}

interface AccountChoice {
    id: string;
    name: string;
}

interface AccountsFieldProps {
    accounts: readonly AccountChoice[];
    chosen: readonly string[];
    onChange: (ids: string[]) => void;
    words: ReportWords;
}

function AccountsField({ accounts, chosen, onChange, words }: AccountsFieldProps) {
    const { copy } = words;
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const first = accounts.find((account) => account.id === chosen[0]);
    let name: string = copy.accounts.all.value;
    if (chosen.length === 1 && first) {
        ({ name } = first);
    } else if (chosen.length > 1) {
        name = copy.accounts.count({ count: chosen.length }).value;
    }
    const needle = query.trim().toLocaleLowerCase();
    const shown =
        needle === "" ? accounts : accounts.filter((account) => account.name.toLocaleLowerCase().includes(needle));
    return (
        <Row label={copy.accounts.label}>
            <Popover
                onOpenChange={(next) => {
                    setOpen(next);
                    if (!next) {
                        setQuery("");
                    }
                }}
                open={open}
            >
                <PopoverTrigger
                    aria-label={copy.accounts.label.value}
                    render={<Button className={TRIGGER} size="sm" type="button" variant="ghost" />}
                >
                    <span className="max-w-48 min-w-0 truncate">{name}</span>
                    {CHEVRON}
                </PopoverTrigger>
                <PopoverContent align="end" className="w-64" sideOffset={6}>
                    <div className="relative">
                        <Glyph
                            className="text-muted-foreground pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2"
                            icon={Search01Icon}
                            size={14}
                        />
                        <Input
                            aria-label={copy.chips.searchAccounts.value}
                            className="text-app-label h-8 ps-8"
                            onChange={(event) => setQuery(event.target.value)}
                            placeholder={copy.chips.searchAccounts.value}
                            value={query}
                        />
                    </div>
                    <Button className={MENU_ITEM} onClick={() => onChange([])} size="sm" type="button" variant="ghost">
                        {copy.accounts.all}
                    </Button>
                    <Separator className="bg-app-rule my-1" />
                    <div className="dash-menu-list flex max-h-64 flex-col gap-0.5 overflow-y-auto">
                        {shown.map((account) => (
                            <label
                                className="text-app-body hover:bg-app-highlight rounded-app-sm flex min-h-8 cursor-default items-center gap-2.5 px-1.5 py-1 select-none"
                                key={account.id}
                            >
                                <Checkbox
                                    checked={chosen.includes(account.id)}
                                    onCheckedChange={(on) =>
                                        onChange(
                                            on ? [...chosen, account.id] : chosen.filter((id) => id !== account.id)
                                        )
                                    }
                                />
                                <span className="min-w-0 truncate">{account.name}</span>
                            </label>
                        ))}
                    </div>
                </PopoverContent>
            </Popover>
        </Row>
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
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const picked = tags.filter((tag) => chosen.includes(tag.id));
    let label: string = copy.chips.allTags.value;
    if (picked.length === 1) {
        label = picked[0]?.name ?? label;
    } else if (picked.length > 1) {
        label = `${picked[0]?.name ?? ""} +${picked.length - 1}`;
    }
    const needle = query.trim().toLocaleLowerCase();
    const shown = needle === "" ? tags : tags.filter((tag) => tag.name.toLocaleLowerCase().includes(needle));
    return (
        <Row label={copy.chips.tags}>
            <Popover
                onOpenChange={(next) => {
                    setOpen(next);
                    if (!next) {
                        setQuery("");
                    }
                }}
                open={open}
            >
                <PopoverTrigger
                    aria-label={copy.chips.tags.value}
                    render={<Button className={TRIGGER} size="sm" type="button" variant="ghost" />}
                >
                    <span className="max-w-48 min-w-0 truncate">{label}</span>
                    {CHEVRON}
                </PopoverTrigger>
                <PopoverContent align="end" className="w-64" sideOffset={6}>
                    <div className="relative">
                        <Glyph
                            className="text-muted-foreground pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2"
                            icon={Search01Icon}
                            size={14}
                        />
                        <Input
                            aria-label={copy.chips.searchTags.value}
                            className="text-app-label h-8 ps-8"
                            onChange={(event) => setQuery(event.target.value)}
                            placeholder={copy.chips.searchTags.value}
                            value={query}
                        />
                    </div>
                    {shown.length === 0 ? (
                        <p className="text-muted-foreground text-app-label px-2 py-2">
                            {tags.length === 0 ? copy.chips.tagsNone : copy.library.noMatch}
                        </p>
                    ) : (
                        <div className="dash-menu-list flex max-h-64 flex-col gap-0.5 overflow-y-auto">
                            {shown.map((tag) => (
                                <label
                                    className="text-app-body hover:bg-app-highlight rounded-app-sm flex min-h-8 cursor-default items-center gap-2.5 px-1.5 py-1 select-none"
                                    key={tag.id}
                                >
                                    <Checkbox
                                        checked={chosen.includes(tag.id)}
                                        onCheckedChange={(on) =>
                                            onChange(on ? [...chosen, tag.id] : chosen.filter((id) => id !== tag.id))
                                        }
                                    />
                                    <span className="min-w-0 truncate">{tag.name}</span>
                                </label>
                            ))}
                        </div>
                    )}
                </PopoverContent>
            </Popover>
        </Row>
    );
}

export interface ReportBuilderProps {
    accounts: readonly AccountChoice[];
    bounds: { current: string; earliest: string };
    definition: Definition;
    name: string;
    onAccounts: (ids: string[]) => void;
    onName: (name: string) => void;
    onPatch: (patch: ReportsPatch) => void;
    tags: readonly TagChoice[];
    words: ReportWords;
}

/** The builder's left column: one row per setting, with the draft name above them. */
export function ReportBuilder({
    accounts,
    bounds,
    definition,
    name,
    onAccounts,
    onName,
    onPatch,
    tags,
    words,
}: ReportBuilderProps) {
    const { copy } = words;
    const change = (next: Partial<Definition>) => onPatch(searchOf({ ...definition, ...next }));
    const dimensions = DIMENSION_ORDER.map((value) => ({ name: copy.dimensions[value].value, value }));
    const groupings = GROUPING_ORDER.map((value) => ({ name: copy.groupings[value].name.value, value }));
    const measures = MEASURE_ORDER.map((value) => ({ name: copy.measures[value].value, value }));
    return (
        <section className="flex min-w-0 flex-col" aria-label={copy.builder.title.value}>
            <TextField
                label={copy.saving.name}
                maxLength={80}
                onChange={(event) => onName(event.target.value)}
                value={name}
            />
            <div className="mt-2 flex min-w-0 flex-col">
                <ChoiceField
                    caption={copy.chips.measure.value}
                    choices={measures}
                    onChange={(measure) => change({ measure })}
                    value={definition.measure}
                />
                <ChoiceField
                    caption={copy.chips.rows.value}
                    choices={dimensions}
                    onChange={(rows) => change({ rows })}
                    value={definition.rows}
                />
                <ChoiceField
                    caption={copy.chips.columns.value}
                    choices={groupings}
                    onChange={(columns) => change({ columns })}
                    value={definition.columns}
                />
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
            </div>
        </section>
    );
}
