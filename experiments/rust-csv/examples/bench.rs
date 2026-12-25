//! cargo run --release --example bench -- file.csv: the parse alone, compiled natively, with no JS on either side.
use std::time::Instant;

use outlayr_csv_spike::parse_csv;

fn main() {
    let path = std::env::args().nth(1).expect("path to a CSV file");
    let text: Vec<u16> = std::fs::read_to_string(path)
        .expect("readable UTF-8 file")
        .encode_utf16()
        .collect();
    let mut best = f64::MAX;
    let mut rows = 0;
    for _ in 0..200 {
        let start = Instant::now();
        rows = std::hint::black_box(parse_csv(std::hint::black_box(&text)))
            .row_ends
            .len();
        best = best.min(start.elapsed().as_secs_f64() * 1000.0);
    }
    println!("rust native, {rows} rows: {best:.2} ms");
}
