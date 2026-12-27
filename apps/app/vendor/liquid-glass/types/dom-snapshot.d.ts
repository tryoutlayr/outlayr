export declare function noting(ctx: CanvasRenderingContext2D, last: unknown[]): CanvasRenderingContext2D;
export declare function isSame(): boolean;
export type DomSnapshotOptions = {
    origin: {
        left: number;
        top: number;
    };
    region?: {
        left: number;
        top: number;
        right: number;
        bottom: number;
    };
    pinnedIn?: {
        left: number;
        top: number;
        right: number;
        bottom: number;
    };
    skip?: (element: Element) => boolean;
    onStale?: () => void;
    cacheKey?: string;
    found?: {
        pinned: Element[];
        touched: boolean;
        loose: boolean;
        text?: boolean;
        within?: {
            left: number;
            top: number;
            right: number;
            bottom: number;
        };
    };
    seen?: Seen;
};
export type Seen = Map<Element, {
    rect: DOMRect;
    style?: CSSStyleDeclaration;
}>;
export declare function textBehind(host: Element): boolean;
export declare function drawDom(ctx: CanvasRenderingContext2D, root: Element, options: DomSnapshotOptions): void;
export declare function drawAround(ctx: CanvasRenderingContext2D, root: Element, box: {
    left: number;
    top: number;
    width: number;
    height: number;
}, reach: number, options: Pick<DomSnapshotOptions, 'skip' | 'onStale' | 'seen'>): void;
