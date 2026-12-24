import { persistAttachmentBytes } from "@/lib/photo-storage";

export function keptScan(image: ArrayBuffer): string | null {
    try {
        return persistAttachmentBytes(new Uint8Array(image));
    } catch (error) {
        console.error("Failed to keep the scanned receipt", error);
        return null;
    }
}
