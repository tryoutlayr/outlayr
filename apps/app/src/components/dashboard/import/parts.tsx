import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import Csv01Icon from "@hugeicons/core-free-icons/Csv01Icon";
import DatabaseBackupIcon from "@hugeicons/core-free-icons/DatabaseBackupIcon";
import Download04Icon from "@hugeicons/core-free-icons/Download04Icon";
import File01Icon from "@hugeicons/core-free-icons/File01Icon";
import Notion01Icon from "@hugeicons/core-free-icons/Notion01Icon";
import PackageIcon from "@hugeicons/core-free-icons/PackageIcon";
import Pdf01Icon from "@hugeicons/core-free-icons/Pdf01Icon";
import Upload04Icon from "@hugeicons/core-free-icons/Upload04Icon";
import Wallet01Icon from "@hugeicons/core-free-icons/Wallet01Icon";
import type { IconSvgElement } from "@hugeicons/react";
import { Link } from "@tanstack/react-router";
import { createContext, useContext, useRef, useState } from "react";
import type { DragEvent, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import bluecoinsLogo from "@/assets/import-sources/bluecoins-72.webp?no-inline";
import bluecoinsLogoLarge from "@/assets/import-sources/bluecoins-144.webp?no-inline";
import churupitosLogo from "@/assets/import-sources/churupitos-72.webp?no-inline";
import churupitosLogoLarge from "@/assets/import-sources/churupitos-144.webp?no-inline";
import moneyManagerLogo from "@/assets/import-sources/money-manager-72.webp?no-inline";
import moneyManagerLogoLarge from "@/assets/import-sources/money-manager-144.webp?no-inline";
import moneyProLogo from "@/assets/import-sources/money-pro-72.webp?no-inline";
import moneyProLogoLarge from "@/assets/import-sources/money-pro-144.webp?no-inline";
import notionLogo from "@/assets/import-sources/notion-72.webp?no-inline";
import notionLogoLarge from "@/assets/import-sources/notion-144.webp?no-inline";
import tuCajaLogo from "@/assets/import-sources/tu-caja-72.webp?no-inline";
import tuCajaLogoLarge from "@/assets/import-sources/tu-caja-144.webp?no-inline";
import { Glyph } from "@/components/dashboard/accounts/glyph";
import { StatusBars } from "@/components/dashboard/shell/status-bars";
import { cn } from "@/lib/utils";

import type { ImportSource } from "./store";

export const ImportOriginContext = createContext(false);

export function BackToData() {
    const copy = useIntlayer("dashboard-import");
    return (
        <div className="border-app-rule flex min-h-12 min-w-0 items-center gap-2 border-b">
            <Link
                className="text-app-body text-app-muted hover:text-app-ink focus-visible:ring-app-tint/25 rounded-app-sm flex min-h-11 items-center gap-1.5 outline-none focus-visible:ring-2"
                to="/settings/data"
            >
                <Glyph icon={ArrowLeft01Icon} size={16} />
                {copy.backToData}
            </Link>
        </div>
    );
}

export function ImportBar({
    back,
    children,
    tabs,
    title,
}: {
    back?: ReactNode;
    children?: ReactNode;
    /** Sits beside the title, before the actions. */
    tabs?: ReactNode;
    title?: ReactNode;
}) {
    const copy = useIntlayer("dashboard-import");
    const fromData = useContext(ImportOriginContext);
    return (
        <div>
            {fromData ? <BackToData /> : null}
            <div className="flex min-h-16 flex-wrap items-center gap-x-4 gap-y-2 py-3">
                {back}
                <h1 className="min-w-0 text-[18px] leading-6 font-semibold wrap-anywhere">{title ?? copy.title}</h1>
                {tabs}
                {children ? (
                    <div className="ms-auto flex min-w-0 flex-wrap items-center gap-2 [&_button]:max-w-full [&_button]:whitespace-normal">
                        {children}
                    </div>
                ) : null}
            </div>
            <StatusBars />
        </div>
    );
}

export function ImportPage({ children }: { children: ReactNode }) {
    return <main className="@container flex min-h-full min-w-0 flex-col px-4 pb-5 sm:px-6">{children}</main>;
}

export const SOURCE_ICON: Record<ImportSource, IconSvgElement> = {
    bluecoins: DatabaseBackupIcon,
    churupitos: File01Icon,
    csv: Csv01Icon,
    moneyManager: Wallet01Icon,
    moneyPro: Pdf01Icon,
    notion: Notion01Icon,
    pdf: Pdf01Icon,
    tuCaja: PackageIcon,
};

const SOURCE_LOGO: Partial<Record<ImportSource, [string, string]>> = {
    bluecoins: [bluecoinsLogo, bluecoinsLogoLarge],
    churupitos: [churupitosLogo, churupitosLogoLarge],
    moneyManager: [moneyManagerLogo, moneyManagerLogoLarge],
    moneyPro: [moneyProLogo, moneyProLogoLarge],
    notion: [notionLogo, notionLogoLarge],
    tuCaja: [tuCajaLogo, tuCajaLogoLarge],
};

const TILE = {
    lg: "size-12 rounded-app-md",
    md: "size-10 rounded-app-md",
    sm: "size-6 rounded-app-xs",
    xs: "size-5 rounded-app-xs",
} as const;

const GLYPH = { lg: 24, md: 20, sm: 19, xs: 16 } as const;
const PIXEL = { lg: 48, md: 40, sm: 24, xs: 20 } as const;

export function SourceTile({ size = "md", source }: { size?: keyof typeof TILE; source: ImportSource }) {
    const logo = SOURCE_LOGO[source];
    if (logo) {
        return (
            <img
                alt=""
                className={`${TILE[size]} flex-none object-cover`}
                height={PIXEL[size]}
                loading="lazy"
                sizes={`${PIXEL[size]}px`}
                src={logo[0]}
                srcSet={`${logo[0]} 72w, ${logo[1]} 144w`}
                width={PIXEL[size]}
            />
        );
    }
    return (
        <span className={`text-muted-foreground flex flex-none items-center justify-center ${TILE[size]}`}>
            <Glyph icon={SOURCE_ICON[source]} size={GLYPH[size]} />
        </span>
    );
}

/** A plain inline notice between rules, as used inside dialogs and detail panels. */
export function Notice({
    action,
    children,
    className = "",
    detail,
    title,
}: {
    action?: ReactNode;
    children?: ReactNode;
    className?: string;
    detail?: ReactNode;
    title: ReactNode;
}) {
    return (
        <output className={cn("border-app-rule flex items-center gap-3 border-y px-1 py-3 text-start", className)}>
            <div className="text-app-body min-w-0 flex-1">
                <b className="text-app-ink block font-medium wrap-anywhere">{title}</b>
                {detail ? (
                    <span className="text-app-label text-muted-foreground mt-0.5 block leading-5 wrap-anywhere">
                        {detail}
                    </span>
                ) : null}
                {children}
            </div>
            {action}
        </output>
    );
}

const hasFiles = (event: DragEvent) => event.dataTransfer.types.includes("Files");

const sourceOf = (target: EventTarget | null) =>
    target instanceof HTMLElement ? (target.closest<HTMLElement>("[data-source]")?.dataset.source ?? null) : null;

/** Counts enter and leave, since dragging across a child fires a leave on the parent. */
export function useFileDrop(onFile: (file: File, target: EventTarget) => void) {
    const depth = useRef(0);
    const [over, setOver] = useState(false);
    const [overSource, setOverSource] = useState<string | null>(null);
    return {
        over,
        overSource,
        props: {
            onDragEnter: (event: DragEvent) => {
                if (hasFiles(event)) {
                    event.preventDefault();
                    depth.current += 1;
                    setOver(true);
                    setOverSource(sourceOf(event.target));
                }
            },
            onDragLeave: () => {
                depth.current = Math.max(0, depth.current - 1);
                if (depth.current === 0) {
                    setOver(false);
                    setOverSource(null);
                }
            },
            onDragOver: (event: DragEvent) => {
                if (hasFiles(event)) {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "copy";
                    const source = sourceOf(event.target);
                    if (source !== overSource) {
                        setOverSource(source);
                    }
                }
            },
            onDrop: (event: DragEvent) => {
                event.preventDefault();
                depth.current = 0;
                setOver(false);
                setOverSource(null);
                const [file] = event.dataTransfer.files;
                if (file) {
                    onFile(file, event.target);
                }
            },
        },
    };
}

export function FilePicker({
    accept,
    children,
    onFile,
}: {
    accept: string;
    children: (open: () => void) => ReactNode;
    onFile: (file: File) => void;
}) {
    const [input, setInput] = useState<HTMLInputElement | null>(null);
    return (
        <>
            {children(() => input?.click())}
            <input
                accept={accept}
                className="hidden"
                onChange={(event) => {
                    const [file] = event.target.files ?? [];
                    event.target.value = "";
                    if (file) {
                        onFile(file);
                    }
                }}
                ref={setInput}
                type="file"
            />
        </>
    );
}

export function DropTile({
    bad = false,
    icon = Upload04Icon,
    over = false,
}: {
    bad?: boolean;
    icon?: IconSvgElement;
    over?: boolean;
}) {
    let tone = "bg-app-fill text-muted-foreground";
    let shown = icon;
    if (over) {
        tone = "bg-primary/18 text-primary";
        shown = Download04Icon;
    } else if (bad) {
        tone = "bg-app-fill text-app-warn";
        shown = File01Icon;
    }
    return (
        <span className={`rounded-app-lg mb-3 flex size-11 items-center justify-center ${tone}`}>
            <Glyph icon={shown} size={20} />
        </span>
    );
}

export const DROPZONE =
    "flex flex-col items-center justify-center rounded-app-lg border border-dashed border-app-strong px-4 text-center transition-colors";

const KILO = 1024;

export function fileSize(bytes: number) {
    return bytes < KILO * KILO
        ? `${bytes === 0 ? 0 : Math.max(1, Math.round(bytes / KILO))} KB`
        : `${(bytes / KILO / KILO).toFixed(1)} MB`;
}
