import Globe02Icon from "@hugeicons/core-free-icons/Globe02Icon";
import Image01Icon from "@hugeicons/core-free-icons/Image01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { api } from "@outlayr/backend/convex/_generated/api";
import { AI_CONSENT_VERSION } from "@outlayr/money/contract";
import { merchantKey } from "@outlayr/money/merchant-key";
import { MERCHANT_NAMES_KEY, merchantNamesOf, renamedMerchant } from "@outlayr/money/merchant-names";
import { useOnChange } from "@outlayr/shared/lifecycle";
import { useRouteContext } from "@tanstack/react-router";
import { useId, useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import { useUploadSquare } from "@/components/dashboard/accounts/identity-picker";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DialogFrame } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { hasAiConsent } from "@/lib/ai-consent";
import type { Doc } from "@/lib/entry-writes";
import { ledgerCollections, openTable } from "@/lib/ledger-db";
import { writeSettings } from "@/lib/ledger-settings";
import { merchantEdited, merchantEntries, websiteDomain } from "@/lib/merchant-writes";
import type { MerchantChange } from "@/lib/merchant-writes";
import { logoUrl, photoSrc } from "@/lib/photo-src";
import { photoTrouble } from "@/lib/photo-upload";
import type { PhotoTrouble } from "@/lib/photo-upload";
import { cn } from "@/lib/utils";

import { useCategoryName } from "../home/format";
import { entryNotices } from "./use-delete";

const LOGO_PREFIX = "merchants/";

type Lookup = { domain: string; state: "checking" | "found" | "missing" } | null;

const startDomainOf = (imageKey: string | undefined | null) =>
    imageKey?.startsWith(LOGO_PREFIX) ? imageKey.slice(LOGO_PREFIX.length) : null;

/** Renames go into the synced rename map too, so the next capture and import arrive under the new name. */
function useMerchantWrite() {
    const db = useLedgerDb();
    const committer = useLedgerCommitter(entryNotices);
    const copy = useIntlayer("dashboard-merchant");
    return (doc: Doc, change: MerchantChange) => {
        const { rows } = merchantEdited(committer.current().books.transactions, doc.localId, change, Date.now());
        const before = openTable(db, ledgerCollections.appMeta).get(MERCHANT_NAMES_KEY)?.value ?? null;
        const remembers = change.everywhere && merchantKey(doc.note) !== "" && doc.note.trim() !== change.name.trim();
        const after = remembers
            ? JSON.stringify(renamedMerchant(merchantNamesOf(before), doc.note, change.name))
            : null;
        const writeNames = (value: string) =>
            writeSettings(db, { [MERCHANT_NAMES_KEY]: value }).catch(() => {
                committer.notify({ failed: true, text: copy.failed.value });
            });
        const revert = () => {
            if (after !== null) {
                void writeNames(before ?? "{}");
            }
        };
        if (after !== null) {
            void writeNames(after);
        }
        if (rows.length === 0) {
            return;
        }
        const held = committer.commitWithUndo(rows, {
            failed: copy.failed.value,
            onUndone: revert,
            text: rows.length === 1 ? copy.saved.value : copy.savedMany({ count: String(rows.length) }).value,
        });
        void held.settled.then((result) => {
            if (result.status === "failed") {
                revert();
            }
        });
    };
}

/** The phone shares a website the same way, so the next person who logs this merchant gets the logo too. */
function useShareWebsite() {
    const convex = useRouteContext({ from: "/_account/_app", select: (context) => context.convexQueryClient });
    const { locale } = useLocale();
    return (args: { categoryName: string | null; currency: string; domain: string; income: boolean; name: string }) => {
        void convex?.convexClient
            .action(api.enrichment.submitWebsite, {
                ...args,
                ...(hasAiConsent() && { aiConsent: AI_CONSENT_VERSION }),
                locale,
            })
            .catch(() => null);
    };
}

function LogoStatus({ domain, imageUrl }: { domain: string | null; imageUrl: string | undefined }) {
    const copy = useIntlayer("dashboard-merchant");
    if (domain === null) {
        return (
            <span className="flex min-w-0 items-center gap-2.5">
                <span className="text-muted-foreground bg-app-fill rounded-app-sm flex size-8 shrink-0 items-center justify-center">
                    {imageUrl ? (
                        <img alt="" className="rounded-app-sm size-full object-cover" loading="lazy" src={imageUrl} />
                    ) : (
                        <HugeiconsIcon icon={Image01Icon} size={16} strokeWidth={2} />
                    )}
                </span>
                <span className="min-w-0">
                    <span className="text-app-body block font-medium">{copy.missing}</span>
                    <span className="text-muted-foreground text-app-label block">{copy.missingHint}</span>
                </span>
            </span>
        );
    }
    return (
        <span className="flex min-w-0 items-center gap-2.5">
            <img
                alt=""
                className="rounded-app-sm bg-card size-8 shrink-0 object-cover"
                loading="lazy"
                src={logoUrl(domain)}
            />
            <span className="text-app-body min-w-0 font-medium wrap-anywhere">{copy.found({ domain })}</span>
        </span>
    );
}

interface MerchantFormProps {
    doc: Doc;
    onDone: () => void;
    onSaved: () => void;
    open: boolean;
}

function MerchantForm({ doc, onDone, onSaved, open }: MerchantFormProps) {
    const copy = useIntlayer("dashboard-merchant");
    const { ledger } = useDashboard();
    const categoryName = useCategoryName();
    const write = useMerchantWrite();
    const share = useShareWebsite();
    const upload = useUploadSquare();
    const formId = useId();
    const fileInput = useRef<HTMLInputElement>(null);
    const saveRef = useRef<HTMLButtonElement>(null);
    const cancelConfirmRef = useRef<HTMLButtonElement>(null);
    const openerRef = useRef<HTMLElement | null>(null);
    const sentConfirm = useRef(false);
    const [name, setName] = useState(doc.note.trim());
    const [everywhere, setEverywhere] = useState(true);
    const [website, setWebsite] = useState(() => startDomainOf(doc.imageKey) ?? "");
    const [lookup, setLookup] = useState<Lookup>(() => {
        const domain = startDomainOf(doc.imageKey);
        return domain ? { domain, state: "found" } : null;
    });
    const [photo, setPhoto] = useState<{ key: string; preview: string } | null>(null);
    const [trouble, setTrouble] = useState<PhotoTrouble | null>(null);
    const [tried, setTried] = useState(false);
    const [confirming, setConfirming] = useState(false);
    const [stepDir, setStepDir] = useState<"next" | "prev" | undefined>(undefined);
    useOnChange([confirming], () => {
        if (confirming) {
            cancelConfirmRef.current?.focus();
            return;
        }
        const opener = openerRef.current?.isConnected ? openerRef.current : saveRef.current;
        opener?.focus();
    });
    const back = () => {
        setStepDir("prev");
        sentConfirm.current = false;
        setConfirming(false);
    };

    const category = ledger.books.categories.find((each) => each.localId === doc.categoryId);
    const current = doc.note.trim();
    const shownName = current || (category ? categoryName({ id: category.localId, name: category.name ?? "" }) : "");
    const entries = merchantEntries(ledger.books.transactions, doc.localId);
    const startDomain = startDomainOf(doc.imageKey);

    const shared = current !== "";
    const spreads = shared && everywhere;
    const newName = name.trim();
    const nameMissing = tried && newName === "";
    const renaming = newName !== "" && newName !== current;
    const foundDomain = lookup?.state === "found" ? lookup.domain : null;
    const newDomain = foundDomain !== null && foundDomain !== startDomain ? foundDomain : null;
    const logoKey = newDomain === null ? undefined : `${LOGO_PREFIX}${newDomain}`;
    const imageKey = photo?.key ?? logoKey;
    const preview = () => {
        if (photo) {
            return photo.preview;
        }
        return foundDomain === null ? photoSrc(doc.imageKey) : logoUrl(foundDomain);
    };
    const change: MerchantChange = { everywhere: spreads, name: newName, ...(imageKey && { imageKey }) };
    const renamedCount = spreads ? entries.filter((each) => each.note !== newName).length : 1;

    const find = () => {
        const domain = websiteDomain(website);
        if (domain === null) {
            setLookup({ domain: website.trim(), state: "missing" });
            return;
        }
        setLookup({ domain, state: "checking" });
        const probe = new Image();
        const settle = (state: "found" | "missing") => () =>
            setLookup((now) => (now?.domain === domain ? { domain, state } : now));
        probe.addEventListener("load", settle("found"));
        probe.addEventListener("error", settle("missing"));
        probe.src = logoUrl(domain);
    };

    const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
        const input = event.target;
        const [file] = input.files ?? [];
        if (!file) {
            return;
        }
        if (!navigator.onLine) {
            input.value = "";
            setTrouble("offline");
            return;
        }
        setTrouble(null);
        try {
            setPhoto(await upload(file));
        } catch (error) {
            input.value = "";
            setTrouble(error instanceof Error ? photoTrouble(error) : "failed");
        }
    };

    const save = () => {
        write(doc, change);
        // Only a found logo is shared with other people's ledgers; a photo of their own stays private.
        if (newDomain !== null && photo === null) {
            share({
                categoryName: category?.name ?? null,
                currency: doc.currency ?? ledger.currency,
                domain: newDomain,
                income: doc.income,
                name: newName,
            });
        }
        onSaved();
        onDone();
    };

    const lookupLine = () => {
        if (lookup?.state === "checking") {
            return { text: copy.checking, tone: "text-muted-foreground" };
        }
        if (lookup?.state === "missing" && lookup.domain !== "") {
            return { text: copy.noLogoThere, tone: "text-destructive" };
        }
        return newDomain === null || photo !== null
            ? null
            : { text: copy.shared({ merchant: newName || shownName }), tone: "text-muted-foreground" };
    };
    const line = lookupLine();
    const confirmTitle = renamedCount > 1 ? copy.confirm.title({ count: String(renamedCount) }) : copy.confirm.titleOne;
    const confirmBody =
        renamedCount > 1
            ? copy.confirm.body({ count: String(renamedCount), from: current, to: newName })
            : copy.confirm.bodyOne({ from: current, to: newName });
    const confirmRename = () => {
        if (sentConfirm.current) {
            return;
        }
        sentConfirm.current = true;
        save();
    };

    const step = confirming
        ? {
              bodyClassName: "hidden!",
              description: (
                  <span className="app-step-in block" data-step="next">
                      {confirmBody}
                  </span>
              ),
              role: "alertdialog" as const,
              showCloseButton: false,
              title: confirmTitle,
          }
        : { title: copy.edit };

    return (
        <DialogFrame
            {...step}
            footer={
                confirming ? (
                    <>
                        <Button onClick={back} ref={cancelConfirmRef} type="button" variant="secondary">
                            {copy.cancel}
                        </Button>
                        <Button onClick={confirmRename} type="button" variant="default">
                            {copy.confirm.action}
                        </Button>
                    </>
                ) : (
                    <>
                        <Button onClick={onDone} type="button" variant="secondary">
                            {copy.cancel}
                        </Button>
                        <Button form={formId} ref={saveRef} type="submit">
                            {copy.save}
                        </Button>
                    </>
                )
            }
            onOpenChange={(next, details) => {
                if (next) {
                    return;
                }
                if (confirming) {
                    details.cancel();
                    back();
                    return;
                }
                onDone();
            }}
            open={open}
        >
            <div
                className={cn("flex flex-col gap-4", !confirming && stepDir === "prev" && "app-step-in")}
                data-step={stepDir}
            >
                <form
                    className="flex flex-col gap-4"
                    id={formId}
                    noValidate
                    onSubmit={(event) => {
                        event.preventDefault();
                        setTried(true);
                        if (newName === "") {
                            return;
                        }
                        if (renaming && spreads) {
                            sentConfirm.current = false;
                            const active = document.activeElement;
                            openerRef.current =
                                active instanceof HTMLElement && active !== document.body ? active : saveRef.current;
                            setStepDir("next");
                            setConfirming(true);
                            return;
                        }
                        save();
                    }}
                >
                    <label className="flex flex-col gap-1.5">
                        <span className="text-app-label text-muted-foreground">{copy.name}</span>
                        <Input
                            autoFocus
                            aria-invalid={nameMissing || undefined}
                            maxLength={64}
                            onChange={(event) => setName(event.target.value)}
                            placeholder={shownName}
                            value={name}
                        />
                        {nameMissing ? (
                            <span className="text-app-warn text-app-label" role="alert">
                                {copy.nameRequired}
                            </span>
                        ) : null}
                    </label>
                    <label className="flex flex-col gap-1.5">
                        <span className="text-app-label text-muted-foreground">{copy.website}</span>
                        <div className="relative">
                            <HugeiconsIcon
                                aria-hidden
                                className="text-muted-foreground pointer-events-none absolute start-3 top-1/2 -translate-y-1/2"
                                icon={Globe02Icon}
                                size={16}
                                strokeWidth={2}
                            />
                            <Input
                                className="ps-9"
                                inputMode="url"
                                onChange={(event) => setWebsite(event.target.value)}
                                onKeyDown={(event) => {
                                    if (event.key === "Enter") {
                                        event.preventDefault();
                                        find();
                                    }
                                }}
                                placeholder={copy.websitePlaceholder.value}
                                value={website}
                            />
                        </div>
                    </label>
                    <div className="border-border flex min-h-11 items-center justify-between gap-3 border-y py-2">
                        <LogoStatus domain={foundDomain} imageUrl={preview()} />
                        <Button
                            disabled={website.trim() === "" || lookup?.state === "checking"}
                            onClick={find}
                            size="sm"
                            type="button"
                            variant="outline"
                        >
                            {copy.find}
                        </Button>
                    </div>
                    <div className="border-border flex min-h-11 items-center justify-between gap-3 border-b py-2">
                        <span className="text-app-label text-muted-foreground">{copy.photo}</span>
                        <Button onClick={() => fileInput.current?.click()} size="sm" type="button" variant="outline">
                            {photo ? copy.photoChosen : copy.choosePhoto}
                        </Button>
                        <Input accept="image/*" hidden onChange={onFile} ref={fileInput} type="file" />
                    </div>
                    <p aria-live="polite" className={`text-app-label min-h-lh ${line?.tone ?? ""}`}>
                        {line?.text}
                    </p>
                    {trouble ? (
                        <p className="text-destructive text-app-label" role="alert">
                            {copy.photoTrouble[trouble]}
                        </p>
                    ) : null}
                    {shared ? (
                        <label className="text-app-body flex items-center gap-2.5">
                            <Checkbox checked={everywhere} onCheckedChange={(next) => setEverywhere(next === true)} />
                            {entries.length > 1
                                ? copy.applies({ count: String(entries.length), merchant: current })
                                : copy.appliesOne({ merchant: current })}
                        </label>
                    ) : null}
                </form>
            </div>
        </DialogFrame>
    );
}

interface MerchantDialogProps {
    entryId: string | null;
    onClose: () => void;
    onSaved: () => void;
}

/** Name, logo and website for one merchant, written to this entry or every entry under the same name. */
export function MerchantDialog({ entryId, onClose, onSaved }: MerchantDialogProps) {
    const { ledger } = useDashboard();
    // The dialog fades out after the id clears, and it should keep its contents while it does.
    // Each open is a fresh form: a cancelled name or photo must not come back on the next open.
    const [shown, setShown] = useState({ id: entryId, opens: 0 });
    const [asked, setAsked] = useState(entryId);
    if (entryId !== asked) {
        setAsked(entryId);
        if (entryId !== null) {
            setShown({ id: entryId, opens: shown.opens + 1 });
        }
    }
    const doc = ledger.books.transactions.find((each) => each.localId === shown.id && each.deletedAt === null);
    if (!doc) {
        return null;
    }
    return (
        <MerchantForm
            doc={doc}
            key={`${doc.localId}:${shown.opens}`}
            onDone={onClose}
            onSaved={onSaved}
            open={entryId !== null}
        />
    );
}
