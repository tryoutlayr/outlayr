//! Port of `parseCsv` in packages/money/src/csv-read.ts. Works on UTF-16 units, because a JS string may hold a lone
//! surrogate that UTF-8 cannot carry and the oracle suite checks that it survives.

mod abi;

const BOM: u16 = 0xfeff;
const QUOTE: u16 = b'"' as u16;
const COMMA: u16 = b',' as u16;
const CR: u16 = b'\r' as u16;
const LF: u16 = b'\n' as u16;

/// Every cell's text back to back, with the end of each cell in `text` and the end of each row in `cell_ends`.
#[derive(Default)]
pub struct Table {
    pub text: Vec<u16>,
    pub cell_ends: Vec<u32>,
    pub row_ends: Vec<u32>,
}

impl Table {
    fn cell_start(&self) -> usize {
        self.cell_ends.last().map_or(0, |end| *end as usize)
    }

    fn row_start(&self) -> usize {
        self.row_ends.last().map_or(0, |end| *end as usize)
    }

    fn field_is_empty(&self) -> bool {
        self.text.len() == self.cell_start()
    }

    fn end_field(&mut self) {
        self.cell_ends.push(self.text.len() as u32);
    }

    fn end_row(&mut self) {
        self.end_field();
        let first = self.row_start();
        let text_before_row = if first == 0 {
            0
        } else {
            self.cell_ends[first - 1] as usize
        };
        if self.text.len() == text_before_row {
            self.cell_ends.truncate(first);
        } else {
            self.row_ends.push(self.cell_ends.len() as u32);
        }
    }
}

pub fn parse_csv(input: &[u16]) -> Table {
    let source = input.strip_prefix(&[BOM]).unwrap_or(input);
    let mut table = Table {
        text: Vec::with_capacity(source.len()),
        ..Table::default()
    };
    let mut quoted = false;
    let mut i = 0;

    while i < source.len() {
        let unit = source[i];
        let next = source.get(i + 1).copied();
        i += 1;
        if quoted {
            if unit != QUOTE {
                table.text.push(unit);
            } else if next == Some(QUOTE) {
                table.text.push(QUOTE);
                i += 1;
            } else {
                quoted = false;
            }
            continue;
        }
        match unit {
            QUOTE if table.field_is_empty() => quoted = true,
            COMMA => table.end_field(),
            LF => table.end_row(),
            CR => {
                if next == Some(LF) {
                    i += 1;
                }
                table.end_row();
            }
            _ => table.text.push(unit),
        }
    }

    if !table.field_is_empty() || table.cell_ends.len() > table.row_start() {
        table.end_row();
    }
    table
}

#[cfg(test)]
mod tests {
    use super::parse_csv;

    fn rows(text: &str) -> Vec<Vec<String>> {
        let table = parse_csv(&text.encode_utf16().collect::<Vec<_>>());
        let (mut cell, mut at) = (0, 0);
        let mut out = Vec::new();
        for row_end in &table.row_ends {
            let mut row = Vec::new();
            while cell < *row_end as usize {
                let end = table.cell_ends[cell] as usize;
                row.push(String::from_utf16(&table.text[at..end]).unwrap());
                at = end;
                cell += 1;
            }
            out.push(row);
        }
        out
    }

    #[test]
    fn drops_blank_rows() {
        assert_eq!(rows("a,b\n,\n1,2"), [["a", "b"], ["1", "2"]]);
        assert!(rows("\n\r\n,,\n").is_empty());
    }

    #[test]
    fn reads_quoted_commas_quotes_and_line_breaks() {
        assert_eq!(
            rows("\u{feff}\"say \"\"hi\"\", twice\nthen\r\nleave\",b\r\n"),
            [["say \"hi\", twice\nthen\r\nleave", "b"]]
        );
    }

    #[test]
    fn keeps_the_quirks_of_the_typescript_reader() {
        assert_eq!(rows("a\"b,\"c\"d"), [["a\"b", "cd"]]);
        assert_eq!(rows("\"\"\"\"\"\"x\",y"), [["\"\"x\"", "y"]]);
        assert_eq!(rows("a,\"open\nstill"), [["a", "open\nstill"]]);
        assert!(rows("\"\"").is_empty());
    }
}
