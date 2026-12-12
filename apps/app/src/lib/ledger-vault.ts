import { isObject } from "effect/Predicate";

const DATABASE = "outlayr-ledger-vault";
const STORE = "copy";
const VERSION = 1;
const IV_BYTES = 12;
const WAIT_MS = 1000;

// A sign-out also invalidates saves still encrypting or waiting to open the database.
let stopped = false;

async function vaultKey(secret: string) {
    const input = new TextEncoder().encode(`outlayr/ledger-copy/v1:${secret}`);
    const digest = await crypto.subtle.digest("SHA-256", input);
    return crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
}

interface Encrypted {
    ciphertext: ArrayBuffer;
    iv: Uint8Array<ArrayBuffer>;
}

type AccessResult = Encrypted | true | null;

function access(operation: "read" | Encrypted): Promise<AccessResult> {
    return new Promise((resolve) => {
        let finished = false;
        let transaction: IDBTransaction | undefined;
        const end = (result: AccessResult) => {
            finished = true;
            clearTimeout(timer);
            resolve(result);
        };
        const timer = setTimeout(() => {
            end(null);
            try {
                transaction?.abort();
            } catch {
                // A completed transaction can still have its event queued.
            }
        }, WAIT_MS);
        const request = indexedDB.open(DATABASE, VERSION);
        request.onupgradeneeded = () => request.result.createObjectStore(STORE);
        const miss = () => end(null);
        request.addEventListener("blocked", miss);
        request.addEventListener("error", miss);
        request.onsuccess = () => {
            const db = request.result;
            try {
                if (finished || stopped) {
                    end(null);
                    return;
                }
                transaction = db.transaction(STORE, operation === "read" ? "readonly" : "readwrite");
                const slot = transaction.objectStore(STORE);
                const read = operation === "read" ? slot.get(STORE) : null;
                if (operation !== "read") {
                    slot.put(operation, STORE);
                }
                transaction.oncomplete = () => {
                    if (!read) {
                        end(true);
                        return;
                    }
                    const row: unknown = read.result;
                    if (isObject(row) && row.iv instanceof Uint8Array && row.ciphertext instanceof ArrayBuffer) {
                        end({ ciphertext: row.ciphertext, iv: new Uint8Array(row.iv) });
                    } else {
                        end(null);
                    }
                };
                transaction.addEventListener("abort", miss);
                transaction.addEventListener("error", miss);
            } catch {
                end(null);
            } finally {
                // close waits for this transaction, without blocking a future version change.
                db.close();
            }
        };
    });
}

export async function readLedgerCopy(secret: string): Promise<string | null> {
    try {
        const record = await access("read");
        if (!record || record === true) {
            return null;
        }
        const text = await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: record.iv },
            await vaultKey(secret),
            record.ciphertext
        );
        return stopped ? null : new TextDecoder().decode(text);
    } catch {
        return null;
    }
}

export async function saveLedgerCopy(secret: string, text: string) {
    try {
        const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
        const ciphertext = await crypto.subtle.encrypt(
            { name: "AES-GCM", iv },
            await vaultKey(secret),
            new TextEncoder().encode(text)
        );
        return !stopped && (await access({ ciphertext, iv })) === true && !stopped;
    } catch {
        return false;
    }
}

export async function clearLedgerCopy() {
    stopped = true;
    await new Promise<void>((resolve) => {
        const request = indexedDB.deleteDatabase(DATABASE);
        const timer = setTimeout(resolve, WAIT_MS);
        const done = () => {
            clearTimeout(timer);
            resolve();
        };
        request.onsuccess = done;
        request.addEventListener("error", done);
        request.onblocked = done;
    }).catch(() => undefined);
}
