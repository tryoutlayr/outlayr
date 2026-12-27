export interface MarkedTitle {
    after: string;
    before: string;
    marked: string;
}

/** Copy wraps the phrase the marker runs over in asterisks: "Know what you can spend *today*". */
export function parseMarkedTitle(title: string): MarkedTitle {
    const [before = "", marked, after, ...extra] = title.split("*");
    if (marked === undefined || after === undefined || extra.length > 0) {
        return { after: "", before: title.replaceAll("*", ""), marked: "" };
    }
    return { after: after.trim(), before: before.trim(), marked: marked.trim() };
}
