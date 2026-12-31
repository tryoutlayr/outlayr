import Upload04Icon from "@hugeicons/core-free-icons/Upload04Icon";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { Button } from "@/components/ui/button";
import type { AppImportReadError } from "@/lib/app-import/read-backup";
import { cn } from "@/lib/utils";

import { FilePicker, fileSize, useFileDrop } from "../parts";
import { Rail } from "../rail";
import { fill, IMPORT_APP_NAMES } from "./model";
import type { WebImportApp } from "./model";
import {
    AppScreen,
    AppSourceMark,
    BarButton,
    GetFileSteps,
    LineRow,
    Notice,
    RailChecklist,
    ScreenTitle,
    StepNote,
} from "./parts";

const MONEY_MANAGER_ACCEPT = ".mmbackup";
const TU_CAJA_ACCEPT = ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const BLUECOINS_ACCEPT = ".fydb";
const MONEY_PRO_ACCEPT = ".pdf,application/pdf";
const CHURUPITOS_ACCEPT = ".json,application/json";

const ACCEPT = {
    moneyManager: MONEY_MANAGER_ACCEPT,
    tuCaja: TU_CAJA_ACCEPT,
    bluecoins: BLUECOINS_ACCEPT,
    moneyPro: MONEY_PRO_ACCEPT,
    churupitos: CHURUPITOS_ACCEPT,
} as const satisfies Record<WebImportApp, string>;

const FORMAT = {
    moneyManager: ".mmbackup",
    tuCaja: ".xlsx",
    bluecoins: ".fydb",
    moneyPro: ".pdf",
    churupitos: ".json",
} as const satisfies Record<WebImportApp, string>;

function useIntroCopy(app: WebImportApp) {
    const { intro } = useIntlayer("dashboard-import-app");
    return {
        bluecoins: intro.bluecoins,
        churupitos: intro.churupitos,
        moneyManager: intro.moneyManager,
        moneyPro: intro.moneyPro,
        tuCaja: intro.tuCaja,
    }[app];
}

function useStepLabels() {
    const { steps } = useIntlayer("dashboard-import-app");
    return { done: steps.done.value, overview: steps.overview.value, upload: steps.upload.value };
}

function UploadRail({ app, copy }: { app: WebImportApp; copy: ReturnType<typeof useIntroCopy> }) {
    const { reading } = useIntlayer("dashboard-import-app");
    const steps = useStepLabels();
    const appName = IMPORT_APP_NAMES[app];
    return (
        <Rail
            details={<RailChecklist items={copy.items} />}
            file={{
                mark: <AppSourceMark app={app} size={26} />,
                meta: reading.local.value,
                name: appName,
            }}
            steps={[
                { label: steps.upload, state: "current" },
                { label: steps.overview, state: "upcoming" },
                { label: steps.done, state: "upcoming" },
            ]}
            summary={{ meta: reading.local.value, name: appName }}
        />
    );
}

interface ShownCopy {
    body: ReactNode;
    title: ReactNode;
}

export function Intro({
    app,
    onCancel,
    onFile,
}: {
    app: WebImportApp;
    onCancel: () => void;
    onFile: (file: File) => void;
}) {
    const { bar, intro } = useIntlayer("dashboard-import-app");
    const copy = useIntroCopy(app);
    const drop = useFileDrop(onFile);
    const appName = IMPORT_APP_NAMES[app];
    return (
        <AppScreen
            bar={{
                actions: <BarButton onClick={onCancel}>{bar.cancel}</BarButton>,
                onBack: onCancel,
                title: appName,
            }}
            rail={<UploadRail app={app} copy={copy} />}
        >
            <ScreenTitle>{copy.title}</ScreenTitle>
            <div className="min-w-0" {...drop.props}>
                <FilePicker accept={ACCEPT[app]} onFile={onFile}>
                    {(open) => (
                        <div
                            className={cn(
                                "rounded-app-lg focus-within:outline-app-focus flex min-h-[240px] flex-col items-center justify-center border border-dashed px-4 text-center transition-colors focus-within:outline-2 focus-within:-outline-offset-2",
                                drop.over
                                    ? "border-primary bg-primary/6 outline-primary outline-2 -outline-offset-2"
                                    : "border-app-strong"
                            )}
                        >
                            <Glyph icon={Upload04Icon} size={28} />
                            <b className="text-app-title mt-4 block font-medium wrap-anywhere">
                                {drop.over ? copy.release : copy.drop}
                            </b>
                            <small className="text-muted-foreground text-app-caption mt-1 block wrap-anywhere">
                                {appName} · {FORMAT[app]}
                            </small>
                            {drop.over ? null : (
                                <Button
                                    className="mt-4 max-sm:min-h-11"
                                    data-edit="file"
                                    onClick={open}
                                    type="button"
                                    variant="default"
                                >
                                    {copy.choose}
                                </Button>
                            )}
                        </div>
                    )}
                </FilePicker>
            </div>
            <div className="mt-6">
                <GetFileSteps steps={copy.steps} title={intro.getFile} />
            </div>
            <StepNote>{intro.note}</StepNote>
        </AppScreen>
    );
}

export function Reading({
    app,
    name,
    onCancel,
    size,
}: {
    app: WebImportApp;
    name: string;
    onCancel: () => void;
    size: number;
}) {
    const { bar, intro, reading } = useIntlayer("dashboard-import-app");
    const copy = useIntroCopy(app);
    const appName = IMPORT_APP_NAMES[app];
    return (
        <AppScreen
            bar={{
                actions: <BarButton onClick={onCancel}>{bar.cancel}</BarButton>,
                onBack: onCancel,
                title: appName,
            }}
            rail={<UploadRail app={app} copy={copy} />}
        >
            <ScreenTitle>{fill(reading.title.value, { app: appName })}</ScreenTitle>
            <LineRow
                leading={<AppSourceMark app={app} size={24} />}
                detail={reading.local}
                title={name}
                trailing={fileSize(size)}
            />
            <Notice detail={reading.nextBody} title={reading.next} />
            <StepNote>{intro.note}</StepNote>
        </AppScreen>
    );
}

function useWrongCopy(app: WebImportApp, kind: AppImportReadError["kind"]): ShownCopy {
    const { wrong } = useIntlayer("dashboard-import-app");
    const shared: Record<AppImportReadError["kind"], ShownCopy> = {
        damaged: { body: wrong.damagedBody, title: wrong.damagedTitle },
        newer: { body: wrong.newerBody, title: wrong.newerTitle },
        notBackup: { body: wrong.moneyManagerBody, title: wrong.moneyManagerTitle },
        notExport: { body: wrong.moneyManagerBody, title: wrong.moneyManagerTitle },
        realbyte: { body: wrong.realbyteBody, title: wrong.realbyteTitle },
    };
    const own: Partial<Record<WebImportApp, Partial<typeof shared>>> = {
        bluecoins: { notExport: { body: wrong.bluecoinsBody, title: wrong.bluecoinsTitle } },
        churupitos: {
            damaged: { body: wrong.churupitosBody, title: wrong.churupitosDamagedTitle },
            notExport: { body: wrong.churupitosBody, title: wrong.churupitosTitle },
        },
        moneyPro: {
            damaged: { body: wrong.moneyProDamagedBody, title: wrong.moneyProDamagedTitle },
            notExport: { body: wrong.moneyProBody, title: wrong.moneyProTitle },
        },
        tuCaja: {
            damaged: { body: wrong.damagedBody, title: wrong.tuCajaDamagedTitle },
            notExport: { body: wrong.tuCajaBody, title: wrong.tuCajaTitle },
        },
    };
    return own[app]?.[kind] ?? shared[kind];
}

export function WrongFile({
    app,
    error,
    name,
    onCancel,
    onFile,
    size,
}: {
    app: WebImportApp;
    error: AppImportReadError;
    name: string;
    onCancel: () => void;
    onFile: (file: File) => void;
    size: number;
}) {
    const { bar, intro, wrong } = useIntlayer("dashboard-import-app");
    const copy = useIntroCopy(app);
    const appName = IMPORT_APP_NAMES[app];
    const accept = ACCEPT[app];
    const shown = useWrongCopy(app, error.kind);
    return (
        <AppScreen
            bar={{
                actions: <BarButton onClick={onCancel}>{bar.cancel}</BarButton>,
                onBack: onCancel,
                title: appName,
            }}
            rail={<UploadRail app={app} copy={copy} />}
        >
            <ScreenTitle>{wrong.title}</ScreenTitle>
            <LineRow
                leading={<AppSourceMark app={app} size={24} />}
                detail={wrong.notRead}
                title={name}
                trailing={fileSize(size)}
            />
            <Notice
                action={
                    <FilePicker accept={accept} onFile={onFile}>
                        {(open) => (
                            <Button
                                className="max-sm:min-h-11"
                                data-edit="file"
                                onClick={open}
                                type="button"
                                variant="default"
                            >
                                {wrong.chooseOther}
                            </Button>
                        )}
                    </FilePicker>
                }
                detail={shown.body}
                title={shown.title}
            />
            <div className="mt-6">
                <GetFileSteps steps={copy.steps} title={intro.getFile} />
            </div>
            <StepNote>{intro.note}</StepNote>
        </AppScreen>
    );
}
