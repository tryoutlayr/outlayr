use crate::{Table, parse_csv};

/// Read from JS as six little-endian u32s.
#[repr(C)]
pub struct View {
    text: *const u16,
    text_len: usize,
    cell_ends: *const u32,
    cells: usize,
    row_ends: *const u32,
    rows: usize,
    table: Table,
}

#[unsafe(no_mangle)]
pub extern "C" fn input_alloc(units: usize) -> *mut u16 {
    Box::into_raw(vec![0u16; units].into_boxed_slice()).cast()
}

/// # Safety
/// `input` must come from `input_alloc(units)` and is freed here.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn parse(input: *mut u16, units: usize) -> *mut View {
    let source = unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(input, units)) };
    let table = parse_csv(&source);
    Box::into_raw(Box::new(View {
        text: table.text.as_ptr(),
        text_len: table.text.len(),
        cell_ends: table.cell_ends.as_ptr(),
        cells: table.cell_ends.len(),
        row_ends: table.row_ends.as_ptr(),
        rows: table.row_ends.len(),
        table,
    }))
}

/// # Safety
/// `view` must come from `parse` and must not be used again.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn view_free(view: *mut View) {
    drop(unsafe { Box::from_raw(view) });
}
