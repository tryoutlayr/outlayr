import * as Crc32 from "effect/encoding/Crc32";

export interface PhotoImage {
    extension: "jpg" | "png";
    height: number;
    type: "image/jpeg" | "image/png";
    width: number;
}

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];
const IHDR = 0x49_48_44_52;
const IDAT = 0x49_44_41_54;
const IEND = 0x49_45_4e_44;
const PNG_CHUNK_OVERHEAD = 12;
const START_OF_SCAN = 0xda;
const END_OF_IMAGE = 0xd9;
// Huffman tables, a reserved marker and arithmetic tables share the frame markers' range.
const NOT_A_FRAME = new Set([0xc4, 0xc8, 0xcc]);

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

const startsWith = (bytes: Uint8Array, signature: readonly number[]) =>
    signature.every((byte, index) => bytes[index] === byte);

// Every checksum is read because a model that copies base64 by hand can drop or change characters mid-file.
function readPng(bytes: Uint8Array): PhotoImage | null {
    const view = viewOf(bytes);
    let at = PNG.length;
    let size: { height: number; width: number } | null = null;
    let hasPixels = false;
    while (at + PNG_CHUNK_OVERHEAD <= bytes.length) {
        const length = view.getUint32(at);
        const end = at + PNG_CHUNK_OVERHEAD + length;
        if (end > bytes.length || view.getUint32(end - 4) !== Crc32.compute(bytes.subarray(at + 4, end - 4))) {
            return null;
        }
        const name = view.getUint32(at + 4);
        if (size === null) {
            if (name !== IHDR || length !== 13) {
                return null;
            }
            size = { height: view.getUint32(at + 12), width: view.getUint32(at + 8) };
        } else if (name === IDAT) {
            hasPixels = true;
        } else if (name === IEND) {
            return hasPixels ? { ...size, extension: "png", type: "image/png" } : null;
        }
        at = end;
    }
    return null;
}

// Cameras append data after the image, so the end marker is searched for rather than expected last.
const endsAfter = (bytes: Uint8Array, start: number) => {
    for (let at = bytes.length - 2; at >= start; at -= 1) {
        if (bytes[at] === 0xff && bytes[at + 1] === END_OF_IMAGE) {
            return true;
        }
    }
    return false;
};

function readJpeg(bytes: Uint8Array): PhotoImage | null {
    const view = viewOf(bytes);
    let at = 2;
    let size: { height: number; width: number } | null = null;
    while (at + 4 <= bytes.length && bytes[at] === 0xff) {
        const marker = view.getUint8(at + 1);
        if (marker === 0xff) {
            at += 1;
            continue;
        }
        const next = at + 2 + view.getUint16(at + 2);
        if (marker === START_OF_SCAN) {
            return size !== null && endsAfter(bytes, next) ? { ...size, extension: "jpg", type: "image/jpeg" } : null;
        }
        if (marker >= 0xc0 && marker <= 0xcf && !NOT_A_FRAME.has(marker)) {
            if (at + 9 > bytes.length) {
                return null;
            }
            size = { height: view.getUint16(at + 5), width: view.getUint16(at + 7) };
        }
        at = next;
    }
    return null;
}

/** What the bytes are, whatever their sender says. Null for anything but a whole JPEG or PNG. */
export function readPhotoImage(bytes: Uint8Array): PhotoImage | null {
    if (startsWith(bytes, PNG)) {
        return readPng(bytes);
    }
    return startsWith(bytes, JPEG) ? readJpeg(bytes) : null;
}
