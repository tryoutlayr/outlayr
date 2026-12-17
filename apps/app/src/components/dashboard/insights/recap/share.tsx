import { useMirror } from "@outlayr/shared/lifecycle";
import { useId, useState } from "react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { LogoMark } from "@/components/logo-mark";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";

import { useInsightsFormat } from "../format";
import type { Daybook } from "../overview/days";
import { useCategoryLabel } from "../overview/format";
import { SegmentedTabs } from "../reports/segmented";
import { useCategoryColors } from "../shell/colors";
import { CARD_SIZES, renderCard } from "./card";
import type { CardInput } from "./card";
import type { Recap } from "./model";
import { topDaysOf, topDaysShareOf } from "./summary";

const LOGO = renderToStaticMarkup(<LogoMark />);

type ShareTab = "image" | "privacy";

interface ShareDialogProps {
    book: Daybook;
    monthLabel: string;
    monthShort: string;
    onClose: () => void;
    open: boolean;
    recap: Recap;
}

/** The recap image: amounts stay hidden until the reader turns them on. */
export function ShareDialog({ book, monthLabel, monthShort, onClose, open, recap }: ShareDialogProps) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-recap");
    const fmt = useInsightsFormat(ledger);
    const categoryLabel = useCategoryLabel();
    const categoryColor = useCategoryColors();
    const amountsId = useId();
    const categoriesId = useId();
    const [amounts, setAmounts] = useState(false);
    const [categories, setCategories] = useState(true);
    const [tab, setTab] = useState<ShareTab>("image");
    const [made, setMade] = useState<{ blob: Blob; of: string; url: string } | null>(null);
    const [failed, setFailed] = useState(false);

    const topDays = topDaysOf(book);
    const topShare = topDaysShareOf(book, topDays);
    const [firstTopDay] = topDays;
    let headline: string;
    if (topDays.length >= 2) {
        headline = copy.card.twoDays({ percent: fmt.share(topShare) }).value;
    } else if (firstTopDay === undefined) {
        headline = copy.card.firstPlain({ month: monthLabel }).value;
    } else {
        headline = copy.card.oneDay({ percent: fmt.share(topShare) }).value;
    }
    const days = book.kind === "year" ? [] : book.days;
    const lastDayIndex = days.length - 1;
    const tickIndexes = [...new Set([0, 7, 14, 21, lastDayIndex])].filter(
        (index) => index >= 0 && index <= lastDayIndex
    );
    const ticks = tickIndexes.map((index) => {
        const day = days[index];
        if (day === undefined) {
            return { index, label: "" };
        }
        return { index, label: index === 0 ? fmt.date(day.day) : String(Number(day.day.slice(8))) };
    });
    const input: CardInput = {
        categories: categories
            ? recap.rows.slice(0, 2).map((row) => ({
                  amount: amounts ? fmt.whole(row.amount) : null,
                  color: categoryColor(row.id),
                  name: categoryLabel(row.id) || row.name,
                  percent: fmt.share(row.share),
              }))
            : [],
        daily: days.map((day) => ({
            color: categories && day.topCategoryId !== null ? categoryColor(day.topCategoryId) : null,
            spent: day.spent,
        })),
        headline,
        monthLabel,
        ticks,
        total: amounts ? fmt.whole(recap.spent) : null,
    };
    const drawn = JSON.stringify(input);
    const [width, height] = CARD_SIZES["4:5"];

    useMirror([drawn, open], () => {
        if (!open) {
            return;
        }
        let stale = false;
        renderCard(input, "4:5", LOGO)
            .then((blob) => {
                if (stale) {
                    return;
                }
                setFailed(false);
                setMade({ blob, of: drawn, url: URL.createObjectURL(blob) });
            })
            .catch(() => {
                if (!stale) {
                    setMade(null);
                    setFailed(true);
                }
            });
        return () => {
            stale = true;
        };
    });

    // The last card stays on screen until the next is drawn, so its URL lives as long as it is held.
    useMirror([made], () => {
        if (made === null) {
            return;
        }
        return () => URL.revokeObjectURL(made.url);
    });

    const ready = made?.of === drawn ? made : null;
    const download = () => {
        if (ready === null) {
            return;
        }
        const link = document.createElement("a");
        link.href = ready.url;
        link.download = `${monthLabel}.png`;
        link.click();
    };

    let preview: ReactNode = null;
    if (made !== null) {
        preview = (
            <img
                alt={copy.dialog.preview.value}
                aria-busy={ready === null}
                className={`block h-auto max-h-[min(48dvh,340px)] w-auto max-w-full object-contain ${
                    ready === null ? "opacity-40" : ""
                }`}
                height={height}
                src={made.url}
                style={{ aspectRatio: `${width} / ${height}` }}
                width={width}
            />
        );
    } else if (!failed) {
        preview = <p className="text-muted-foreground text-app-label text-center">{copy.dialog.creating.value}</p>;
    }

    const tabs = [
        { label: copy.dialog.image, value: "image" as const },
        { label: copy.dialog.privacy, value: "privacy" as const },
    ];

    return (
        <Dialog onOpenChange={(next) => next || onClose()} open={open}>
            <DialogContent
                className="rounded-app-xl max-h-[calc(100dvh-2rem)] gap-0 overflow-y-auto p-5 sm:max-w-md"
                showCloseButton
            >
                <DialogHeader className="pe-8 pb-4">
                    <DialogTitle className="text-app-title leading-6 font-semibold">
                        {copy.dialog.title({ month: monthShort }).value}
                    </DialogTitle>
                </DialogHeader>
                <div className="flex min-h-0 flex-col gap-4">
                    <SegmentedTabs
                        ariaLabel={copy.dialog.tabs.value}
                        full
                        onChange={setTab}
                        options={tabs}
                        value={tab}
                    />
                    {tab === "image" ? (
                        <div className="flex min-h-64 items-center justify-center">{preview}</div>
                    ) : (
                        <p className="text-muted-foreground text-app-label leading-5">{copy.dialog.note.value}</p>
                    )}
                    <div className="flex flex-col">
                        <div className="border-border flex min-h-12 items-center justify-between gap-3 border-t py-3">
                            <label className="text-app-body" htmlFor={amountsId}>
                                {copy.dialog.amounts}
                            </label>
                            <Switch checked={amounts} id={amountsId} onCheckedChange={setAmounts} />
                        </div>
                        <div className="border-border flex min-h-12 items-center justify-between gap-3 border-t py-3">
                            <label className="text-app-body" htmlFor={categoriesId}>
                                {copy.dialog.categories}
                            </label>
                            <Switch checked={categories} id={categoriesId} onCheckedChange={setCategories} />
                        </div>
                    </div>
                    {failed ? (
                        <p className="text-destructive text-app-label" role="alert">
                            {copy.dialog.failed.value}
                        </p>
                    ) : null}
                </div>
                <div className="mt-5 flex gap-2 [&>*]:flex-1">
                    <Button onClick={onClose} type="button" variant="outline">
                        {copy.dialog.cancel}
                    </Button>
                    <Button disabled={ready === null} onClick={download} type="button" variant="default">
                        {copy.dialog.save}
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
