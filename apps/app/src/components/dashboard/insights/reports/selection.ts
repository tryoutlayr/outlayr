/** The report row and column a chart segment or pivot cell points at. `total` and null open the whole selection. */
export interface ReportSelection {
    columnKey: string | null;
    rowId: string;
}
