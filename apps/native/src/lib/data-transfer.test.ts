import { expect, test, vi } from "vite-plus/test";

const mockDeleted: string[] = [];

vi.mock("expo-file-system", () => {
    class Entry {
        readonly name: string;
        constructor(name: string) {
            this.name = name;
        }
        delete() {
            mockDeleted.push(this.name);
        }
    }
    class File extends Entry {}
    class Directory extends Entry {}
    const cache = {
        list: () => [
            new File("outlayr-backup.zip"),
            new Directory("DocumentPicker"),
            new Directory("ImagePicker"),
            new Directory("com.facebook.react.packagerserver"),
        ],
    };
    return { Directory, File, Paths: { cache } };
});
vi.mock("expo-document-picker", () => ({}));
vi.mock("expo-sharing", () => ({}));

import { clearSharedFiles } from "./data-transfer";

// An import leaves the app's own copy of the file, with everything that was in it.
test("clears what was shared and the copies of what was picked, and nothing else in the cache", () => {
    clearSharedFiles();
    expect(mockDeleted).toStrictEqual(["outlayr-backup.zip", "DocumentPicker", "ImagePicker"]);
});
