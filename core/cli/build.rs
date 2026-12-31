/// Some editions of Windows (N) have no Media Foundation. Then only reading MP3 and the like fails, and not the start of the whole program.
fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    for name in ["mfplat.dll", "mfreadwrite.dll"] {
        println!("cargo:rustc-link-arg-bins=/DELAYLOAD:{name}");
    }
    println!("cargo:rustc-link-arg-bins=delayimp.lib");
}
