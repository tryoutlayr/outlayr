/** A ratio as a whole percent in the reader's number locale, rounded the way Math.round is: "37%", "37 %". */
export function wholePercentFormat(numberLocale: string, signDisplay: "auto" | "exceptZero" = "auto") {
    const unit = new Intl.NumberFormat(numberLocale, { signDisplay, style: "unit", unit: "percent" });
    // `|| 0` folds -0 so a tiny negative share never reads "-0%".
    return (ratio: number) => unit.format(Math.round(ratio * 100) || 0);
}
