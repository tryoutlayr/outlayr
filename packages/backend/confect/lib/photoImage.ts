import * as Crc32 from "effect/encoding/Crc32";

import { concatBytes } from "./concatBytes";

export interface PhotoImage {
    bytes: Uint8Array<ArrayBuffer>;
    extension: "jpg" | "png";
    height: number;
    type: "image/jpeg" | "image/png";
    width: number;
}

type Size = Pick<PhotoImage, "height" | "width">;

const ascii = (text: string) => new TextEncoder().encode(text);

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

const startsWith = (bytes: Uint8Array, signature: Uint8Array) =>
    signature.every((byte, index) => bytes[index] === byte);

const ORIENTATION = 0x01_12;
const SHORT = 3;
const TIFF_ENTRY = 12;

/** Reads the first directory only. The others hold the camera, the location and the thumbnail. */
function orientationOf(tiff: Uint8Array) {
    const view = viewOf(tiff);
    const isLittle = startsWith(tiff, ascii("II"));
    if (tiff.length < 8 || !(isLittle || startsWith(tiff, ascii("MM")))) {
        return null;
    }
    const start = view.getUint32(4, isLittle);
    const count = start + 2 <= tiff.length ? view.getUint16(start, isLittle) : 0;
    for (let index = 0; index < count; index += 1) {
        const at = start + 2 + index * TIFF_ENTRY;
        if (at + TIFF_ENTRY > tiff.length) {
            break;
        }
        if (view.getUint16(at, isLittle) === ORIENTATION && view.getUint16(at + 2, isLittle) === SHORT) {
            const value = view.getUint16(at + 8, isLittle);
            return value >= 1 && value <= 8 ? value : null;
        }
    }
    return null;
}

/** A TIFF block with one entry, so a phone photo stays upright without the rest of what the camera wrote. */
function orientationOnly(orientation: number) {
    const tiff = new Uint8Array(26);
    const view = viewOf(tiff);
    tiff.set(ascii("MM"));
    view.setUint16(2, 42);
    view.setUint32(4, 8);
    view.setUint16(8, 1);
    view.setUint16(10, ORIENTATION);
    view.setUint16(12, SHORT);
    view.setUint32(14, 1);
    view.setUint16(18, orientation);
    return tiff;
}

const PNG = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const PNG_CHUNK_OVERHEAD = 12;
// What decides how the picture looks, animation and color included. Everything else is dropped, known or not.
const PNG_KEPT = new Set([
    "IHDR",
    "PLTE",
    "IDAT",
    "IEND",
    "tRNS",
    "gAMA",
    "cHRM",
    "sRGB",
    "iCCP",
    "cICP",
    "sBIT",
    "bKGD",
    "pHYs",
    "mDCV",
    "cLLI",
    "acTL",
    "fcTL",
    "fdAT",
]);

function pngChunk(name: string, data: Uint8Array) {
    const chunk = concatBytes([new Uint8Array(4), ascii(name), data, new Uint8Array(4)]);
    const view = viewOf(chunk);
    view.setUint32(0, data.length);
    view.setUint32(chunk.length - 4, Crc32.compute(chunk.subarray(4, -4)));
    return chunk;
}

// Every checksum is read because a model that copies base64 by hand can drop or change characters mid-file.
function readPng(bytes: Uint8Array): PhotoImage | null {
    const view = viewOf(bytes);
    const kept: Uint8Array[] = [PNG];
    let at = PNG.length;
    let size: Size | null = null;
    let hasPixels = false;
    while (at + PNG_CHUNK_OVERHEAD <= bytes.length) {
        const length = view.getUint32(at);
        const end = at + PNG_CHUNK_OVERHEAD + length;
        if (end > bytes.length || view.getUint32(end - 4) !== Crc32.compute(bytes.subarray(at + 4, end - 4))) {
            return null;
        }
        const name = String.fromCodePoint(...bytes.subarray(at + 4, at + 8));
        const data = bytes.subarray(at + 8, end - 4);
        if (size === null) {
            if (name !== "IHDR" || length !== 13) {
                return null;
            }
            size = { height: view.getUint32(at + 12), width: view.getUint32(at + 8) };
        }
        hasPixels ||= name === "IDAT";
        if (PNG_KEPT.has(name)) {
            kept.push(bytes.subarray(at, end));
        }
        const orientation = name === "eXIf" ? orientationOf(data) : null;
        if (orientation !== null) {
            kept.push(pngChunk(name, orientationOnly(orientation)));
        }
        if (name === "IEND") {
            return hasPixels ? { ...size, bytes: concatBytes(kept), extension: "png", type: "image/png" } : null;
        }
        at = end;
    }
    return null;
}

const JPEG = Uint8Array.of(0xff, 0xd8);
const END_OF_IMAGE = 0xd9;
const START_OF_SCAN = 0xda;
const APP0 = 0xe0;
const APP1 = 0xe1;
const APP2 = 0xe2;
const APP14 = 0xee;
const EXIF = ascii("Exif\0\0");
// Quantization tables, line count and restart interval.
const JPEG_TABLES = new Set([0xdb, 0xdc, 0xdd]);
// Huffman tables, a reserved marker and arithmetic tables share the frame markers' range.
const NOT_A_FRAME = new Set([0xc4, 0xc8, 0xcc]);

function segment(marker: number, payload: Uint8Array) {
    const length = payload.length + 2;
    return concatBytes([Uint8Array.of(0xff, marker, Math.floor(length / 256), length % 256), payload]);
}

/** The app segments that change how the picture looks, without what else they can hold, such as a thumbnail. */
function appSegment(marker: number, payload: Uint8Array) {
    if (marker === APP0 && payload.length >= 14 && startsWith(payload, ascii("JFIF\0"))) {
        return segment(marker, concatBytes([payload.subarray(0, 12), new Uint8Array(2)]));
    }
    if (marker === APP1 && startsWith(payload, EXIF)) {
        const orientation = orientationOf(payload.subarray(EXIF.length));
        return orientation === null ? null : segment(marker, concatBytes([EXIF, orientationOnly(orientation)]));
    }
    if (marker === APP2 && startsWith(payload, ascii("ICC_PROFILE\0"))) {
        return segment(marker, payload);
    }
    return marker === APP14 && startsWith(payload, ascii("Adobe")) ? segment(marker, payload.subarray(0, 12)) : null;
}

/** Where the next marker is. Inside a scan, 0xff counts only when no zero or restart marker follows. */
function scanEnd(bytes: Uint8Array, start: number) {
    let at = bytes.indexOf(0xff, start);
    while (at !== -1 && at + 1 < bytes.length) {
        const next = bytes[at + 1] ?? 0;
        if (next !== 0 && next !== 0xff && !(next >= 0xd0 && next <= 0xd7)) {
            return at;
        }
        at = bytes.indexOf(0xff, next === 0xff ? at + 1 : at + 2);
    }
    return bytes.length;
}

// Phones append more pictures after the image, each with its own Exif, so nothing past its real end is kept.
function readJpeg(bytes: Uint8Array): PhotoImage | null {
    const view = viewOf(bytes);
    const kept: Uint8Array[] = [JPEG];
    let at = JPEG.length;
    let size: Size | null = null;
    let hasPixels = false;
    while (at + 2 <= bytes.length && bytes[at] === 0xff) {
        const marker = view.getUint8(at + 1);
        if (marker === 0xff) {
            at += 1;
            continue;
        }
        if (marker === END_OF_IMAGE) {
            kept.push(Uint8Array.of(0xff, END_OF_IMAGE));
            return size !== null && hasPixels
                ? { ...size, bytes: concatBytes(kept), extension: "jpg", type: "image/jpeg" }
                : null;
        }
        const next = at + 4 <= bytes.length ? at + 2 + view.getUint16(at + 2) : bytes.length + 1;
        if (marker < 0xc0 || (marker >= 0xd0 && marker <= 0xd8) || next < at + 4 || next > bytes.length) {
            return null;
        }
        const isFrame = marker <= 0xcf && !NOT_A_FRAME.has(marker);
        if (isFrame) {
            if (next < at + 9) {
                return null;
            }
            size ??= { height: view.getUint16(at + 5), width: view.getUint16(at + 7) };
        }
        if (marker === START_OF_SCAN) {
            hasPixels = true;
            const end = scanEnd(bytes, next);
            kept.push(bytes.subarray(at, end));
            at = end;
            continue;
        }
        if (marker <= 0xcf || JPEG_TABLES.has(marker)) {
            kept.push(bytes.subarray(at, next));
        } else {
            const app = appSegment(marker, bytes.subarray(at + 4, next));
            if (app !== null) {
                kept.push(app);
            }
        }
        at = next;
    }
    return null;
}

/**
 * What the bytes are, whatever their sender says, without where and when the photo was taken. Null for anything but a
 * whole JPEG or PNG.
 */
export function readPhotoImage(bytes: Uint8Array): PhotoImage | null {
    if (startsWith(bytes, PNG)) {
        return readPng(bytes);
    }
    return startsWith(bytes, JPEG) ? readJpeg(bytes) : null;
}
