// Every extension a backup, export or a commonly mistaken file carries. Anything else could be part of a person's
// name ("Maria.Perez"), so it is reported as "other".
const KNOWN_EXTENSIONS = new Set([
    "csv",
    "db",
    "fydb",
    "json",
    "mmbackup",
    "numbers",
    "ods",
    "pdf",
    "sqlite",
    "tsv",
    "txt",
    "xls",
    "xlsx",
    "zip",
]);

export function fileExtension(name: string): string {
    const dot = name.lastIndexOf(".");
    if (dot <= 0 || dot === name.length - 1) {
        return "none";
    }
    const extension = name.slice(dot + 1).toLowerCase();
    return KNOWN_EXTENSIONS.has(extension) ? `.${extension}` : "other";
}

export interface ImportFile {
    name: string;
    mimeType?: string | null;
    size?: number | null;
}

interface ImportFailedProperties {
    file_extension: string;
    file_size_bytes?: number;
    mime_type?: string;
    reason: string;
    rejection_detail: string;
}

/** What `import_failed` may carry: the file's shape and the reader's stage, never its name or contents. */
export function importFailedProperties(file: ImportFile, error: { detail: string; kind: string }) {
    const properties: ImportFailedProperties = {
        file_extension: fileExtension(file.name),
        reason: error.kind,
        rejection_detail: error.detail,
    };
    if (file.mimeType) {
        properties.mime_type = file.mimeType;
    }
    if (file.size != null) {
        properties.file_size_bytes = file.size;
    }
    return properties;
}
