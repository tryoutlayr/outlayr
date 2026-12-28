import bankEmailRemovalsTable from "../../tables/bankEmailRemovals";

/**
 * Table handle for `bankEmailRemovals`. Pass it to `reader.table` or `writer.table` to
 * select this table without loading other application tables.
 *
 * **Details**
 *
 * `Fields` describes the user-defined fields; `Doc` also includes `_id` and
 * `_creationTime`. Importing the handle does not evaluate its field-schema
 * callback.
 *
 * @category schemas
 */
export default bankEmailRemovalsTable("bankEmailRemovals");
