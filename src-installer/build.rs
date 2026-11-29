use std::env;
use std::fs;
use std::path::PathBuf;

#[cfg(windows)]
fn compress_lznt1(input: &[u8]) -> Vec<u8> {
    use std::ffi::c_void;

    const COMPRESSION_FORMAT_LZNT1: u16 = 0x0002;
    const COMPRESSION_ENGINE_MAXIMUM: u16 = 0x0100;
    const FORMAT: u16 = COMPRESSION_FORMAT_LZNT1 | COMPRESSION_ENGINE_MAXIMUM;

    #[link(name = "ntdll")]
    extern "system" {
        fn RtlGetCompressionWorkSpaceSize(
            format: u16,
            compress_ws_size: *mut u32,
            decompress_ws_size: *mut u32,
        ) -> i32;
        fn RtlCompressBuffer(
            format: u16,
            uncompressed_buf: *const u8,
            uncompressed_size: u32,
            compressed_buf: *mut u8,
            compressed_size: u32,
            chunk_size: u32,
            final_compressed_size: *mut u32,
            workspace: *mut c_void,
        ) -> i32;
    }

    unsafe {
        let mut comp_ws: u32 = 0;
        let mut decomp_ws: u32 = 0;
        let st = RtlGetCompressionWorkSpaceSize(FORMAT, &mut comp_ws, &mut decomp_ws);
        assert!(st >= 0, "RtlGetCompressionWorkSpaceSize failed: {st:#x}");

        let mut workspace = vec![0u8; comp_ws as usize];
        // Worst-case compressed buffer slightly larger than input
        let mut out = vec![0u8; input.len() + (input.len() / 8) + 4096];
        let mut final_size: u32 = 0;

        let st = RtlCompressBuffer(
            FORMAT,
            input.as_ptr(),
            input.len() as u32,
            out.as_mut_ptr(),
            out.len() as u32,
            4096,
            &mut final_size,
            workspace.as_mut_ptr() as *mut c_void,
        );
        assert!(st >= 0, "RtlCompressBuffer failed: {st:#x}");
        out.truncate(final_size as usize);

        // Prepend 4-byte little-endian uncompressed length
        let mut framed = Vec::with_capacity(4 + out.len());
        framed.extend_from_slice(&(input.len() as u32).to_le_bytes());
        framed.extend_from_slice(&out);
        framed
    }
}

#[cfg(not(windows))]
fn compress_lznt1(input: &[u8]) -> Vec<u8> {
    let mut framed = Vec::with_capacity(4 + input.len());
    framed.extend_from_slice(&(input.len() as u32).to_le_bytes());
    framed.extend_from_slice(input);
    framed
}

fn main() {
    let manifest_dir = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let repo_root = manifest_dir.parent().unwrap();
    let out_dir = PathBuf::from(env::var("OUT_DIR").unwrap());

    let desktop_src = repo_root
        .join("src-tauri")
        .join("target")
        .join("release")
        .join("gauss.exe");
    let helper_src = repo_root
        .join("src-helper")
        .join("target")
        .join("release")
        .join("gauss-helper.exe");

    println!("cargo:rerun-if-changed={}", desktop_src.display());
    println!("cargo:rerun-if-changed={}", helper_src.display());

    let desktop_bytes = fs::read(&desktop_src).unwrap_or_else(|e| {
        panic!(
            "Could not read {} ({e}). Build the desktop app first: pnpm tauri build --no-bundle",
            desktop_src.display()
        )
    });
    let helper_bytes = fs::read(&helper_src).unwrap_or_else(|e| {
        panic!(
            "Could not read {} ({e}). Build the helper first: pnpm helper:build",
            helper_src.display()
        )
    });

    let desktop_comp = compress_lznt1(&desktop_bytes);
    let helper_comp = compress_lznt1(&helper_bytes);

    fs::write(out_dir.join("gauss_desktop.lznt1"), &desktop_comp).unwrap();
    fs::write(out_dir.join("gauss_helper.lznt1"), &helper_comp).unwrap();

    println!(
        "cargo:rustc-env=GAUSS_DESKTOP_RAW_BYTES={}",
        desktop_bytes.len()
    );
    println!(
        "cargo:rustc-env=GAUSS_HELPER_RAW_BYTES={}",
        helper_bytes.len()
    );
}
