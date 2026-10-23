fn main() {
  // tauri-build 不会为图标发 rerun-if-changed，缺这行换图标后 exe 资源不更新
  println!("cargo:rerun-if-changed=icons/icon.ico");
  tauri_build::build()
}
