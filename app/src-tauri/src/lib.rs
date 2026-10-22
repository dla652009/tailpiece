use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use tauri::Manager;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    name: String,
    path: String,
    is_dir: bool,
}

#[derive(Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Prefs {
    last_file: Option<String>,
    dark: bool,
    focus: bool,
}

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("{path}：{e}"))
}

/// 原子写：同目录先写 .tmp 再 rename。
/// 绝不"顺手格式化"——不补末行换行、不改行尾符、不 trim，写进去什么就是什么。
#[tauri::command]
fn write_text_file(path: String, contents: String) -> Result<(), String> {
    atomic_write(Path::new(&path), contents.as_bytes())
}

fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let dir = path.parent().ok_or("路径没有父目录")?;
    let name = path
        .file_name()
        .ok_or("路径没有文件名")?
        .to_string_lossy()
        .to_string();
    let tmp = dir.join(format!(".{name}.tmp"));

    fs::write(&tmp, bytes).map_err(|e| format!("写临时文件失败：{e}"))?;
    fs::rename(&tmp, path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("替换原文件失败：{e}")
    })
}

#[tauri::command]
fn list_workspace(dir: String) -> Result<Vec<FileEntry>, String> {
    let mut out = Vec::new();
    for entry in fs::read_dir(&dir).map_err(|e| format!("{dir}：{e}"))? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        let is_dir = path.is_dir();
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with('.') {
            continue;
        }
        if !is_dir && !name.ends_with(".md") && !name.ends_with(".markdown") && !name.ends_with(".txt") {
            continue;
        }
        out.push(FileEntry {
            name,
            path: path.to_string_lossy().to_string(),
            is_dir,
        });
    }
    out.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then(a.name.cmp(&b.name)));
    Ok(out)
}

#[tauri::command]
fn save_asset(dir: String, file_name: String, bytes: Vec<u8>) -> Result<String, String> {
    let dir = Path::new(&dir).join("assets");
    fs::create_dir_all(&dir).map_err(|e| format!("建 assets 目录失败：{e}"))?;
    let target = dir.join(&file_name);
    fs::write(&target, bytes).map_err(|e| format!("写图片失败：{e}"))?;
    Ok(target.to_string_lossy().to_string())
}

#[tauri::command]
fn watch_workspace(_dir: String) -> Result<(), String> {
    // M1 接 notify：只用于外部改动提示，不做自动合并
    Ok(())
}

#[tauri::command]
fn export_html(path: String, html: String) -> Result<(), String> {
    atomic_write(Path::new(&path), html.as_bytes())
}

fn prefs_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("找不到配置目录：{e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("建配置目录失败：{e}"))?;
    Ok(dir.join("prefs.json"))
}

#[tauri::command]
fn load_prefs(app: tauri::AppHandle) -> Result<Prefs, String> {
    let file = prefs_path(&app)?;
    match fs::read_to_string(&file) {
        Ok(text) => serde_json::from_str(&text).map_err(|e| format!("配置损坏：{e}")),
        Err(_) => Ok(Prefs::default()),
    }
}

#[tauri::command]
fn save_prefs(app: tauri::AppHandle, prefs: Prefs) -> Result<(), String> {
    let file = prefs_path(&app)?;
    let text = serde_json::to_string_pretty(&prefs).map_err(|e| e.to_string())?;
    atomic_write(&file, text.as_bytes())
}

#[tauri::command]
fn app_info() -> Result<serde_json::Value, String> {
    Ok(serde_json::json!({
        "version": env!("CARGO_PKG_VERSION"),
        "platform": std::env::consts::OS,
    }))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            read_text_file,
            write_text_file,
            list_workspace,
            save_asset,
            watch_workspace,
            export_html,
            load_prefs,
            save_prefs,
            app_info
        ])
        .run(tauri::generate_context!())
        .expect("启动失败");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("tailpiece-test-{tag}"));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn atomic_write_keeps_bytes_exactly() {
        let dir = temp_dir("atomic");
        let file = dir.join("a.md");
        // 故意不写末行换行、带 CRLF 与尾随空格：一个字都不能被改
        let original = "# 标题\r\n正文有尾随空格   \r\n没有末行换行";
        atomic_write(&file, original.as_bytes()).unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), original);
        // 不留临时文件
        let leftovers: Vec<_> = fs::read_dir(&dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().ends_with(".tmp"))
            .collect();
        assert!(leftovers.is_empty(), "临时文件没有清理");
    }

    #[test]
    fn atomic_write_overwrites_existing() {
        let dir = temp_dir("overwrite");
        let file = dir.join("b.md");
        fs::write(&file, "old").unwrap();
        atomic_write(&file, b"new").unwrap();
        assert_eq!(fs::read_to_string(&file).unwrap(), "new");
    }

    #[test]
    fn list_workspace_only_returns_markdown() {
        let dir = temp_dir("list");
        fs::write(dir.join("a.md"), "x").unwrap();
        fs::write(dir.join("b.txt"), "x").unwrap();
        fs::write(dir.join("c.png"), "x").unwrap();
        let entries = list_workspace(dir.to_string_lossy().to_string()).unwrap();
        let names: Vec<_> = entries.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, vec!["a.md", "b.txt"]);
    }
}
