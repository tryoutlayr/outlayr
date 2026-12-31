export interface ShownSecret {
    kind: "signing" | "token";
    value: string;
}

let minting = false;
let pages = 0;
let waiting: ShownSecret | null = null;

/**
 * The one secret being made, from the tap that asks for it until the sheet that shows it closes. Outside React because
 * the page and its sheets are separate routes, and never in a route's params, which outlive the sheet.
 */
export const webhookMint = {
    /** False while another secret is on its way or on screen: a second save would replace it before it is copied. */
    begin() {
        if (minting) {
            return false;
        }
        minting = true;
        return true;
    },
    end() {
        minting = false;
        waiting = null;
    },
    enterPage() {
        pages += 1;
        return () => {
            pages -= 1;
        };
    },
    /** False when the user has left the webhooks page, where nothing would explain the secret. */
    handOver(secret: ShownSecret) {
        if (pages === 0) {
            webhookMint.end();
            return false;
        }
        waiting = secret;
        return true;
    },
    isBusy: () => minting,
    waiting: () => waiting,
};
