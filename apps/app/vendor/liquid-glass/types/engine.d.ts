export type Rgb = [number, number, number];
export type Rgba = [number, number, number, number];
export type GlassFace = {
    dark: boolean;
    gamma: number;
    lift: number;
    gain: number;
    curve: number;
    saturation: number;
    bezel: number;
    pull: number;
    shine: number;
    sheen: number;
    hairline: number;
    hairlineCap: number;
    follow?: number;
    kitLight?: number;
    share?: number;
    spread?: number;
    frost?: number;
    split?: number;
    dim?: number;
    tint?: {
        color: Rgb;
        alpha: number;
    };
    squircle?: boolean;
    shadow: {
        y: number;
        sigma: number;
        alpha: number;
    };
};
export type GlassLens = {
    left: number;
    top: number;
    width: number;
    height: number;
    room?: {
        x: number;
        top: number;
    };
    unit: number;
    cx: number;
    cy: number;
    hx: number;
    hy: number;
    radius: number;
    corners?: [number, number, number, number];
    bodyX: number;
    droplet?: {
        x: number;
        r: number;
        k: number;
    };
    droplets?: {
        x: number;
        y: number;
        r: number;
        k: number;
    }[];
    blob?: {
        x: number;
        y: number;
        hx: number;
        hy: number;
        r: number;
        k: number;
        neck?: {
            x: number;
            w: number;
        };
        fade?: {
            amount: number;
            reach: number;
        };
        material?: {
            frost: number;
            blur: number;
            bendCurve: number;
            bendDepth: number;
            borderAlpha?: number;
            borderWidth?: number;
            color?: Rgb;
            saturation?: number;
            borderShade?: number;
        };
    };
    bevel: number;
    band?: number;
    shadow: number;
    shadowSoftness: number;
    shadowOffset: number;
    shadowFlush?: boolean;
    face?: GlassFace;
    frame?: {
        shine: number;
        sheen: number;
        hairline: number;
        hairlineCap: number;
        body: number;
    };
    strength: number;
    color: Rgb;
    surface: Rgb;
    edgeClear: number;
    border?: Rgb;
    borderAlpha?: number;
    borderWidth?: number;
    outline?: {
        color: Rgb;
        alpha: number;
        width: number;
    };
    refraction?: {
        paint: (back: CanvasRenderingContext2D, front: CanvasRenderingContext2D, kept?: boolean) => void | boolean | 'back' | 'same';
        front?: false;
        refract: number;
        magnify: number;
        dispersion: number;
        blurCenter: number;
        blurEdge: number;
        frost: number;
        blur?: number;
        blurMix?: number;
        radial?: number;
        bezel?: {
            depth: number;
            bend: number;
            zoom?: number;
            split?: number;
            shine?: number;
        };
        tab?: {
            lift: number;
            size: number;
            zoom: number;
            dark: boolean;
            px?: number;
        };
        part?: boolean;
    };
    reflection?: {
        paint: (around: CanvasRenderingContext2D, reach: number) => void;
        height: number;
        live?: boolean;
    };
    tune?: {
        rim?: number;
        rimWidth?: number;
        fresnel?: number;
        inner?: number;
        reflection?: number;
        caustic?: number;
        mirror?: number;
        bendCurve?: number;
        bendDepth?: number;
        saturation?: number;
        frostEdge?: number;
    };
    cursorLight: boolean;
    glow?: {
        x: number;
        y: number;
        r: number;
        amount: number;
        blob?: number;
        halo?: {
            around: 'body' | 'blob';
            amount: number;
        };
    };
    pointerLight?: boolean;
    lightOf?: GlassView;
    shows?: {
        x: number;
        y: number;
        w: number;
        h: number;
    }[];
    screenX: number;
    screenY: number;
    scale?: number;
};
export type GlassView = {
    canvas: HTMLCanvasElement;
    ctx: CanvasRenderingContext2D;
    dirty: boolean;
    repaint?: boolean;
    around?: 'moving' | 'changed';
    visible: boolean;
    step: (dt: number, reducedMotion: boolean) => boolean;
    lens: (refresh: boolean) => GlassLens | null;
    drawn?: () => void;
    lost: () => void;
    pull?: boolean;
    held?: boolean;
    grow?: number;
    button?: boolean;
    flash?: number;
    pressArea?: Element;
    choices?: boolean;
    pulled?: {
        x: number;
        y: number;
        sx: number;
        sy: number;
    };
    near?: Element[];
    follows?: boolean;
    parts?: readonly GlassPart[];
};
export type GlassPart = 'face' | 'tab' | 'frame' | 'bend' | 'pass' | 'drops' | 'blob' | 'near' | 'lit';
export type GlassEngine = {
    add: (view: GlassView) => void;
    remove: (view: GlassView) => void;
    prepare: (parts?: readonly GlassPart[], later?: boolean) => void;
    wake: () => void;
    drive: (step: (dt: number) => boolean) => () => void;
    light: (view: GlassView, how?: {
        on?: HTMLElement;
        press?: boolean;
        brief?: boolean;
    }) => void;
    lit: (view: GlassView) => boolean;
    awaits: (host: Element) => boolean;
    resolveColor: (css: string) => Rgba;
};
export type Spring = {
    x: number;
    v: number;
};
export declare function stepSpring(s: Spring, target: number, { omega, zeta }: {
    omega: number;
    zeta: number;
}, dt: number): boolean;
export declare const GLOW: {
    amount: number;
    stack: number;
    select: number;
    selectReach: number;
    selectSpread: number;
    selectLeave: number;
    reach: number;
    spread: number;
    hold: number;
    riseSpeed: number;
    fadeSpeed: number;
    spreadSpeed: number;
    cover: number;
    coverUntil: number;
    coverFadeSpeed: number;
    halo: number;
};
export declare const MIRROR: {
    line: number;
    band: number;
    depth: number;
    fall: number;
    soft: number;
    gain: number;
    dim: number;
    under: number;
    underFull: number;
    reach: number;
    reachMin: number;
    reachMax: number;
    near: number;
    mid: number;
    far: number;
    bounce: number;
    tint: number;
    fade: number;
};
export declare const GLOW_SMALL: typeof GLOW;
export declare const GLOW_BRIEF: {
    hold: number;
    riseSpeed: number;
    fadeSpeed: number;
    spreadSpeed: number;
};
export declare const MORPH_GLOW: typeof GLOW;
export declare const MORPH_GLOW_SMALL: typeof GLOW;
export declare const LIGHT: {
    on: boolean;
    strength: number;
    strengthDark: number;
    press: number;
    size: number;
    sizeMin: number;
    sizeMax: number;
    rise: number;
    riseBounce: number;
    fade: number;
};
export declare const SPRINGS: {
    readonly press: {
        readonly omega: 16;
        readonly zeta: 0.6;
    };
    readonly hoverX: {
        readonly omega: 17;
        readonly zeta: 0.42;
    };
    readonly hoverY: {
        readonly omega: 12;
        readonly zeta: 0.34;
    };
    readonly dropletOut: {
        readonly omega: 5;
        readonly zeta: 0.72;
    };
    readonly dropletIn: {
        readonly omega: 13;
        readonly zeta: 0.7;
    };
    readonly budBody: {
        readonly omega: 9;
        readonly zeta: 0.6;
    };
    readonly budOut: {
        readonly omega: 10.8;
        readonly zeta: 0.75;
    };
    readonly budIn: {
        readonly omega: 31.46;
        readonly zeta: 1;
    };
    readonly slide: {
        readonly omega: 14;
        readonly zeta: 0.75;
    };
    readonly drag: {
        readonly omega: 40;
        readonly zeta: 0.999;
    };
};
export declare const PULL: {
    on: boolean;
    smallUntil: number;
    smallReach: number;
    smallReachPerPx: number;
    reach: number;
    reachPerPx: number;
    reachMax: number;
    resistance: number;
    follow: number;
    followPerPx: number;
    release: number;
    releaseBounce: number;
    stretch: number;
    stretchPerSpeed: number;
    stretchPerDrift: number;
    smallStretchMax: number;
    stretchMax: number;
    driftIn: number;
    driftOut: number;
};
export declare const COHESION: {
    on: boolean;
    reach: number;
    reachMin: number;
    reachMax: number;
    light: number;
    lightFade: number;
};
export declare function cohesionSoftness(height: number): number;
export declare const BUD: {
    wait: number;
    lead: number;
    stagger: number;
    from: number;
    seed: number;
    grown: number;
    grownStep: number;
    overshoot: number;
    softness: number;
};
export declare const HANDED_ON: WeakSet<Event>;
export type GlassTempo = 'default' | 'quick';
export declare const QUICK: {
    stretch: {
        open: number;
        close: number;
    };
    morph: {
        open: number;
        close: number;
    };
    menu: {
        open: number;
        close: number;
    };
};
export declare const glassTempo: () => GlassTempo;
export declare function setGlassTempo(tempo: GlassTempo): void;
export declare function onGlassTempo(listener: () => void): () => undefined;
export declare const tempoOf: (own?: GlassTempo) => GlassTempo;
export declare const TEMPO_CSS = "[data-glass-tempo=quick]{--glass-swap-time:.25s;--glass-swap-ease:cubic-bezier(0.23,1,0.32,1);--glass-letter-time:.25s;--glass-letter-ease:cubic-bezier(0.23,1,0.32,1)}\n[data-glass-tempo=default]{--glass-swap-time:.38s;--glass-swap-ease:cubic-bezier(.2,.8,.2,1);--glass-letter-time:.4s;--glass-letter-ease:ease-out}";
export declare function rubberBand(offset: number, limit: number, resistance?: number): number;
export declare const GOOEY: {
    weight: number;
    openSpeed: number;
    openDamping: number;
    closeSpeed: number;
    detachAt: number;
    snapSpeed: number;
    neckSoftness: number;
    neckPull: number;
    kick: number;
    recoilSpeed: number;
    recoilDamping: number;
    triggerJolt: number;
    panelJolt: number;
    triggerSag: number;
    itemsAt: number;
    itemsGap: number;
    itemsFade: number;
    smallNeckSoftness: number;
    smallEdgeFade: number;
    smallEdgeReach: number;
    smallNeck: number;
    smallNeckWide: number;
};
export declare const MORPH: {
    openSpeed: number;
    openDamping: number;
    crossSpeed: number;
    crossDamping: number;
    pinch: number;
    calmSpeed: number;
    closePace: number;
    labelOut: number;
    contentFade: number;
    labelBlur: number;
    contentBlur: number;
    zoom: number;
    gooey: number;
    softness: number;
    seed: number;
    cornersFrom: number;
    weight: number;
    kick: number;
    swingSpeed: number;
    swingDamping: number;
    throw: number;
    openDelay: number;
    drop: number;
    dropDelay: number;
    dropSpeed: number;
    dropDamping: number;
    closeDelay: number;
    closeSoft: number;
    closeSpeed: number;
    closeFade: number;
    closeGlowReach: number;
    closeKick: number;
    frostFrom: number;
    frostTo: number;
};
export declare const MENU: {
    open: number;
    openBounce: number;
    close: number;
    closeBounce: number;
    reach: number;
    reachBounce: number;
    size: number;
    sizeBounce: number;
    reachAcross: number;
    reachAcrossBounce: number;
    sizeAcross: number;
    sizeAcrossBounce: number;
    round: number;
    roundFrom: number;
    roundUntil: number;
    labelFrom: number;
    labelTo: number;
    labelBlur: number;
    contentFrom: number;
    contentTo: number;
    closeFade: number;
    contentBlur: number;
    contentZoom: number;
    contentZoomFrom: number;
    frostFrom: number;
    frostTo: number;
};
export declare const lerp: (a: number, b: number, t: number) => number;
export declare const clamp: (v: number, a?: number, b?: number) => number;
export declare const smooth: (a: number, b: number, v: number) => number;
export declare const mixRgb: (a: Rgb, b: Rgb, t: number) => Rgb;
export declare const rgbCss: (c: Rgb) => string;
export declare function surfaceColorOf(el: Element | null): string;
export declare const DESIGN_HEIGHT = 120;
export declare function announceGlass(...parts: GlassPart[]): void;
export declare const settled: (canvas: HTMLCanvasElement) => HTMLCanvasElement;
export declare function getGlassEngine(): GlassEngine | null;
