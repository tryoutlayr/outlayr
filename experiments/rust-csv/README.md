# Rust CSV spike

An experiment, not used by any app. `src/lib.rs` ports `parseCsv` from `packages/money/src/csv-read.ts`; `js/csv-wasm.ts` calls it through WebAssembly; `js/csv-tuned.ts` is the same reader in faster TypeScript, as the control.

Needs Rust with the `wasm32-unknown-unknown` target. From this folder:

```sh
cargo test
cargo build --release --target wasm32-unknown-unknown
cp target/wasm32-unknown-unknown/release/outlayr_csv_spike.wasm js/csv.wasm
```

From the repo root:

```sh
# Both readers against csv-read.ts on 50,000 generated texts each
vp test run --config experiments/rust-csv/vite.config.ts
# The money package's own CSV suites with only parseCsv swapped
vp test run --config experiments/rust-csv/vite.config.ts --mode wasm
vp test run --config experiments/rust-csv/vite.config.ts --mode tuned
vpx experiments/rust-csv/js/bench.ts 5000
```
