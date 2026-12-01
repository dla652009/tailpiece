use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, Runtime};

/// 主窗口 label，和 tauri.conf.json 对齐
const WINDOW_LABEL: &str = "main";
/// 最近文件上限。前端 pushRecent 也按 12 条裁，这里只是兜底
const RECENT_MAX: usize = 12;
/// 正文呈现方式白名单，与 contracts.ts 的 ViewMode 对齐。
/// 配置里存自由字符串而不是 enum：用户手改写错时降级成默认，别让编辑器起不来
const VIEW_MODES: [&str; 3] = ["follow", "rendered", "source"];
/// 设置项合法区间，与 contracts.ts 的 SETTING_DEFAULTS 注释约定一致。
/// 手改写坏了就清成 None，让前端回落默认值，而不是纠正成一个用户没选的数
const FONT_SIZE_RANGE: (f64, f64) = (13.0, 22.0);
const MEASURE_RANGE: (f64, f64) = (34.0, 64.0);
const AUTOSAVE_DELAY_RANGE: (f64, f64) = (200.0, 5000.0);

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FileEntry {
    name: String,
    path: String,
    is_dir: bool,
}

/// 一条最近打开记录，字段与 src/shared/contracts.ts 的 RecentFile 一一对应
#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct RecentFile {
    pub path: String,
    pub name: String,
    /// 毫秒时间戳，越大越新
    pub at: f64,
}

/// 窗口几何（逻辑像素），字段与 contracts.ts 的 WindowState 一一对应
#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct WindowState {
    pub w: f64,
    pub h: f64,
    pub x: f64,
    pub y: f64,
    pub maximized: bool,
}

/// 持久化偏好。旧版本写的配置缺字段时全部落到 default，不会反序列化失败。
#[derive(Serialize, Deserialize, Default, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct Prefs {
    pub last_file: Option<String>,
    pub dark: bool,
    pub recent: Vec<RecentFile>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub window: Option<WindowState>,
    pub find_regex: bool,
    /// 上次的正文呈现方式。存字符串不存 enum，非法值在 normalize_prefs 里清掉
    #[serde(skip_serializing_if = "Option::is_none")]
    pub view_mode: Option<String>,
    /// 正文字号（px），13–22；越界或 NaN 在 normalize_prefs 里清成 None
    #[serde(skip_serializing_if = "Option::is_none")]
    pub font_size: Option<f64>,
    /// 中文版心（em），34–64
    #[serde(skip_serializing_if = "Option::is_none")]
    pub measure: Option<f64>,
    /// 段末尾花开关，None 表示用户没调过
    #[serde(skip_serializing_if = "Option::is_none")]
    pub show_tail: Option<bool>,
    /// 自动保存总开关，None 表示用户没调过（前端按关处理）
    #[serde(skip_serializing_if = "Option::is_none")]
    pub autosave: Option<bool>,
    /// 自动保存间隔（ms），200–5000
    #[serde(skip_serializing_if = "Option::is_none")]
    pub autosave_delay: Option<f64>,
}

/// savePrefs 的入参：只带要改的字段，缺的沿用磁盘旧值。
/// 用 Option<Option<T>> 区分「字段没发」（外层 None）和「显式发 null」（Some(None)）。
#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
struct PrefsPatch {
    #[serde(default, deserialize_with = "some_option")]
    last_file: Option<Option<String>>,
    dark: Option<bool>,
    recent: Option<Vec<RecentFile>>,
    #[serde(default, deserialize_with = "some_option")]
    window: Option<Option<WindowState>>,
    find_regex: Option<bool>,
    /// viewMode 只增不改：没发就沿用磁盘旧值（显式 null 也当没发，白名单外由 normalize 清）
    view_mode: Option<String>,
    /// 设置项：没发就沿用磁盘旧值，发了就在 normalize 里校验区间
    font_size: Option<f64>,
    measure: Option<f64>,
    show_tail: Option<bool>,
    autosave: Option<bool>,
    autosave_delay: Option<f64>,
}

/// 让 Option<Option<T>> 能把 JSON null 反序列化成 Some(None)
fn some_option<'de, T, D>(de: D) -> Result<Option<Option<T>>, D::Error>
where
    T: Deserialize<'de>,
    D: serde::Deserializer<'de>,
{
    Option::<T>::deserialize(de).map(Some)
}

impl PrefsPatch {
    fn apply(self, base: &mut Prefs) {
        if let Some(last_file) = self.last_file {
            base.last_file = last_file;
        }
        if let Some(dark) = self.dark {
            base.dark = dark;
        }
        if let Some(recent) = self.recent {
            base.recent = recent;
        }
        if let Some(window) = self.window {
            base.window = window;
        }
        if let Some(find_regex) = self.find_regex {
            base.find_regex = find_regex;
        }
        if let Some(view_mode) = self.view_mode {
            base.view_mode = Some(view_mode);
        }
        if let Some(font_size) = self.font_size {
            base.font_size = Some(font_size);
        }
        if let Some(measure) = self.measure {
            base.measure = Some(measure);
        }
        if let Some(show_tail) = self.show_tail {
            base.show_tail = Some(show_tail);
        }
        if let Some(autosave) = self.autosave {
            base.autosave = Some(autosave);
        }
        if let Some(autosave_delay) = self.autosave_delay {
            base.autosave_delay = Some(autosave_delay);
        }
    }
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
fn save_asset(doc_path: String, file_name: String, bytes: Vec<u8>) -> Result<String, String> {
    // 入参是**文档路径**，不是目录：目录一律由这里推。
    // 之前让前端算 parentDir，根目录文件会算成 "E:"，Path::new("E:").join("assets")
    // 是盘符相对路径，Windows 会按进程当前目录解析——图就写进 src-tauri 里去了。
    let doc = Path::new(&doc_path);
    if !doc.is_absolute() {
        return Err(format!("文档路径不是绝对路径：{doc_path}"));
    }
    let parent = doc
        .parent()
        .ok_or_else(|| format!("文档路径没有上级目录：{doc_path}"))?;
    let dir = parent.join("assets");
    fs::create_dir_all(&dir).map_err(|e| format!("建 assets 目录失败：{e}"))?;
    let target = dir.join(&file_name);
    fs::write(&target, bytes).map_err(|e| format!("写图片失败：{e}"))?;
    Ok(target.to_string_lossy().to_string())
}

/// 自定义协议名。markdown 里存的是相对路径，WebView 按页面 origin 取不到磁盘文件，
/// 于是渲染前换成 `tpimg://` 地址，由这里读盘吐字节。
/// 只放行图片后缀，capabilities 里依旧零 fs 权限。
const IMAGE_SCHEME: &str = "tpimg";

fn hex_val(byte: u8) -> Option<u8> {
    match byte {
        b'0'..=b'9' => Some(byte - b'0'),
        b'a'..=b'f' => Some(byte - b'a' + 10),
        b'A'..=b'F' => Some(byte - b'A' + 10),
        _ => None,
    }
}

/// 只解 %XX，不碰 '+'（路径里加号是加号，不是空格）
fn percent_decode(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(high), Some(low)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push(high * 16 + low);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn image_mime(path: &Path) -> Option<&'static str> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    Some(match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "bmp" => "image/bmp",
        "svg" => "image/svg+xml",
        "ico" => "image/x-icon",
        _ => return None,
    })
}

fn image_response(
    status: u16,
    body: Vec<u8>,
    mime: &'static str,
) -> tauri::http::Response<std::borrow::Cow<'static, [u8]>> {
    tauri::http::Response::builder()
        .status(status)
        .header("Content-Type", mime)
        .header("Access-Control-Allow-Origin", "*")
        .header("Cache-Control", "no-cache")
        .body(std::borrow::Cow::Owned(body))
        .unwrap_or_else(|_| tauri::http::Response::new(std::borrow::Cow::Owned(Vec::new())))
}

fn serve_image(uri: &tauri::http::Uri) -> tauri::http::Response<std::borrow::Cow<'static, [u8]>> {
    // Windows 上地址形如 http://tpimg.localhost/E%3A%2F...%2Fx.png
    let decoded = percent_decode(uri.path().trim_start_matches('/'));
    let path = PathBuf::from(decoded.trim_start_matches('/'));
    if !path.is_absolute() {
        return image_response(403, Vec::new(), "text/plain");
    }
    let mime = match image_mime(&path) {
        Some(mime) => mime,
        None => return image_response(403, Vec::new(), "text/plain"),
    };
    match fs::read(&path) {
        Ok(bytes) => image_response(200, bytes, mime),
        Err(_) => image_response(404, Vec::new(), "text/plain"),
    }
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

fn prefs_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app
        .path()
        .app_config_dir()
        .map_err(|e| format!("找不到配置目录：{e}"))?;
    fs::create_dir_all(&dir).map_err(|e| format!("建配置目录失败：{e}"))?;
    Ok(dir.join("prefs.json"))
}

/// 解析偏好。空文件当默认值；坏 JSON 由调用方兜底。
fn parse_prefs(text: &str) -> Result<Prefs, serde_json::Error> {
    if text.trim().is_empty() {
        return Ok(Prefs::default());
    }
    serde_json::from_str(text)
}

/// 读偏好：文件不存在、空文件、坏 JSON 都退化成默认值，旧配置绝不能把应用打挂。
/// 坏 JSON 先挪成 prefs.json.bak 留档，方便事后查，也避免下次保存踩着坏文件。
fn read_prefs_file(file: &Path) -> Result<Prefs, String> {
    let text = match fs::read_to_string(file) {
        Ok(text) => text,
        Err(_) => return Ok(Prefs::default()),
    };
    match parse_prefs(&text) {
        Ok(mut prefs) => {
            normalize_prefs(&mut prefs);
            Ok(prefs)
        }
        Err(_) => {
            let _ = fs::rename(file, file.with_extension("json.bak"));
            Ok(Prefs::default())
        }
    }
}

fn write_prefs(file: &Path, prefs: &Prefs) -> Result<(), String> {
    let text = serde_json::to_string_pretty(prefs).map_err(|e| format!("序列化配置失败：{e}"))?;
    atomic_write(file, text.as_bytes())
}

/// 区间校验：越界或非有限数清成 None，前端回落 SETTING_DEFAULTS
fn clamp_optional(value: Option<f64>, (min, max): (f64, f64)) -> Option<f64> {
    value.filter(|v| v.is_finite() && *v >= min && *v <= max)
}

/// 兜底裁剪：路径空的记录丢掉，最近列表不超过上限，呈现方式不在白名单就当缺省，
/// 字号/版心/保存间隔越界同样清成缺省
fn normalize_prefs(prefs: &mut Prefs) {
    prefs.recent.retain(|item| !item.path.is_empty());
    prefs.recent.truncate(RECENT_MAX);
    if prefs
        .view_mode
        .as_deref()
        .is_some_and(|mode| !VIEW_MODES.contains(&mode))
    {
        prefs.view_mode = None;
    }
    prefs.font_size = clamp_optional(prefs.font_size, FONT_SIZE_RANGE);
    prefs.measure = clamp_optional(prefs.measure, MEASURE_RANGE);
    prefs.autosave_delay = clamp_optional(prefs.autosave_delay, AUTOSAVE_DELAY_RANGE);
}

#[tauri::command]
fn load_prefs(app: AppHandle) -> Result<Prefs, String> {
    read_prefs_file(&prefs_path(&app)?)
}

/// 配置只做补丁式写入：前端漏发的字段（比如只关心 dark 的老调用）沿用磁盘旧值，
/// 不会把 recent / window 一起清掉。
#[tauri::command]
fn save_prefs(app: AppHandle, prefs: PrefsPatch) -> Result<(), String> {
    let file = prefs_path(&app)?;
    let mut merged = read_prefs_file(&file)?;
    prefs.apply(&mut merged);
    normalize_prefs(&mut merged);
    write_prefs(&file, &merged)
}

#[tauri::command]
fn app_info() -> Result<serde_json::Value, String> {
    Ok(serde_json::json!({
        "version": env!("CARGO_PKG_VERSION"),
        "platform": std::env::consts::OS,
    }))
}

/// Rust 侧记住的窗口几何。最大化时 inner_size 拿到的是屏幕尺寸，
/// 所以这里只存"正常态"的大小与位置，最大化单独记个标志位。
#[derive(Default)]
struct WindowMemory(Mutex<Option<WindowState>>);

impl WindowMemory {
    fn snapshot(&self) -> Option<WindowState> {
        self.0.lock().ok().and_then(|slot| slot.clone())
    }

    fn set(&self, state: WindowState) {
        if let Ok(mut slot) = self.0.lock() {
            *slot = Some(state);
        }
    }

    /// 把标志位合并进已记住的几何（没有几何就不动）
    fn mark_maximized(&self, maximized: bool) {
        if let Ok(mut slot) = self.0.lock() {
            if let Some(state) = slot.as_mut() {
                state.maximized = maximized;
            }
        }
    }
}

/// setup 拿到的是 WebviewWindow，窗口事件里给的是 Window，两边几何 API 同名但不是同一个类型，
/// 用这层薄封装把差异挡在外面。
trait WindowOps {
    /// 当前窗口几何（逻辑像素）。最大化时读到的不是窗口本身的大小，别当正常态用。
    fn geometry(&self) -> Option<WindowState>;
    fn maximized(&self) -> bool;
    /// 各屏幕的逻辑坐标矩形 (x, y, w, h)：物理像素除以各自缩放比例
    fn screens(&self) -> Vec<(f64, f64, f64, f64)>;
    fn apply_size(&self, w: f64, h: f64);
    fn apply_position(&self, x: f64, y: f64);
    fn apply_maximize(&self);
}

macro_rules! impl_window_ops {
    ($($ty:ident),+ $(,)?) => {
        $(
            impl<R: Runtime> WindowOps for tauri::$ty<R> {
                fn geometry(&self) -> Option<WindowState> {
                    let scale = self.scale_factor().ok()?;
                    if !(scale.is_finite() && scale > 0.0) {
                        return None;
                    }
                    let pos = self.outer_position().ok()?;
                    let size = self.inner_size().ok()?;
                    Some(WindowState {
                        w: f64::from(size.width) / scale,
                        h: f64::from(size.height) / scale,
                        x: f64::from(pos.x) / scale,
                        y: f64::from(pos.y) / scale,
                        maximized: false,
                    })
                }

                fn maximized(&self) -> bool {
                    self.is_maximized().unwrap_or(false)
                }

                fn screens(&self) -> Vec<(f64, f64, f64, f64)> {
                    self.available_monitors()
                        .unwrap_or_default()
                        .iter()
                        .map(|monitor| {
                            let scale = monitor.scale_factor();
                            let scale = if scale.is_finite() && scale > 0.0 { scale } else { 1.0 };
                            let pos = monitor.position();
                            let size = monitor.size();
                            (
                                f64::from(pos.x) / scale,
                                f64::from(pos.y) / scale,
                                f64::from(size.width) / scale,
                                f64::from(size.height) / scale,
                            )
                        })
                        .collect()
                }

                fn apply_size(&self, w: f64, h: f64) {
                    let _ = self.set_size(LogicalSize::new(w, h));
                }

                fn apply_position(&self, x: f64, y: f64) {
                    let _ = self.set_position(LogicalPosition::new(x, y));
                }

                fn apply_maximize(&self) {
                    let _ = self.maximize();
                }
            }
        )+
    };
}

impl_window_ops!(Window, WebviewWindow);

/// 窗口移动/缩放时刷新记忆：正常态记几何，最大化/最小化只翻标志位
fn observe_window(window: &dyn WindowOps, memory: &WindowMemory) {
    if !window.maximized() {
        if let Some(state) = window.geometry() {
            memory.set(state);
        }
        return;
    }
    memory.mark_maximized(true);
}

/// 关窗时定稿：正常态几何 + 当前最大化标志
fn capture_window(window: &dyn WindowOps, memory: &WindowMemory) -> Option<WindowState> {
    let maximized = window.maximized();
    let mut state = memory.snapshot();
    if state.is_none() && !maximized {
        state = window.geometry();
    }
    state.map(|mut state| {
        state.maximized = maximized;
        state
    })
}

fn persist_window_state(app: &AppHandle, state: &WindowState) -> Result<(), String> {
    let file = prefs_path(app)?;
    let mut prefs = read_prefs_file(&file)?;
    prefs.window = Some(state.clone());
    write_prefs(&file, &prefs)
}

/// 挡住明显是垃圾的历史数据（坏配置、跨机器、显示器拔掉）
fn sanitize_window_state(state: WindowState) -> Option<WindowState> {
    let finite = [state.w, state.h, state.x, state.y]
        .iter()
        .all(|value| value.is_finite());
    if !finite || state.w < 200.0 || state.h < 150.0 || state.w > 20_000.0 || state.h > 20_000.0 {
        return None;
    }
    if state.x.abs() > 100_000.0 || state.y.abs() > 100_000.0 {
        return None;
    }
    Some(state)
}

/// 至少留 80×40 逻辑像素在屏内才还原位置，否则交给窗口自己居中
fn visible_on_screens(rect: (f64, f64, f64, f64), screens: &[(f64, f64, f64, f64)]) -> bool {
    let (x, y, w, h) = rect;
    screens.iter().any(|&(sx, sy, sw, sh)| {
        let overlap_w = (x + w).min(sx + sw) - x.max(sx);
        let overlap_h = (y + h).min(sy + sh) - y.max(sy);
        overlap_w >= 80.0 && overlap_h >= 40.0
    })
}

/// 屏幕变小了就别把窗口还原成比屏幕还大
fn fit_size(state: &mut WindowState, screens: &[(f64, f64, f64, f64)]) {
    let max_w = screens.iter().map(|screen| screen.2).fold(0.0_f64, f64::max);
    let max_h = screens.iter().map(|screen| screen.3).fold(0.0_f64, f64::max);
    if max_w >= 200.0 {
        state.w = state.w.min(max_w);
    }
    if max_h >= 150.0 {
        state.h = state.h.min(max_h);
    }
}

fn apply_window_state(window: &dyn WindowOps, saved: &WindowState) {
    let Some(mut state) = sanitize_window_state(saved.clone()) else {
        return;
    };
    let screens = window.screens();
    fit_size(&mut state, &screens);
    window.apply_size(state.w, state.h);
    if visible_on_screens((state.x, state.y, state.w, state.h), &screens) {
        window.apply_position(state.x, state.y);
    }
    if state.maximized {
        window.apply_maximize();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        // 检查更新：签名公钥与更新源写在 tauri.conf.json 的 plugins.updater 里
        .plugin(tauri_plugin_updater::Builder::new().build())
        // 更新装完后重启应用（前端只调 relaunch，不碰进程权限）
        .plugin(tauri_plugin_process::init())
        // 本地图片：markdown 里的相对路径在渲染前换成 tpimg:// 地址，这里读盘回字节
        .register_uri_scheme_protocol(IMAGE_SCHEME, |_app, request| serve_image(request.uri()))
        .manage(WindowMemory::default())
        .setup(|app| {
            // 启动还原窗口大小/位置/最大化。几何记在 prefs.window 里，由 Rust 自己维护，
            // 前端不需要碰 window API，也就没多开一条权限。
            let memory = app.state::<WindowMemory>();
            if let Some(window) = app.get_webview_window(WINDOW_LABEL) {
                if let Ok(file) = prefs_path(app.handle()) {
                    if let Ok(prefs) = read_prefs_file(&file) {
                        if let Some(state) = prefs.window.clone() {
                            if let Some(normal) = sanitize_window_state(state.clone()) {
                                memory.set(WindowState {
                                    maximized: false,
                                    ..normal
                                });
                            }
                            apply_window_state(&window, &state);
                        }
                    }
                }
                observe_window(&window, memory.inner());
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() != WINDOW_LABEL {
                return;
            }
            let memory = window.state::<WindowMemory>();
            match event {
                tauri::WindowEvent::Resized(_) | tauri::WindowEvent::Moved(_) => {
                    observe_window(window, memory.inner())
                }
                tauri::WindowEvent::CloseRequested { .. } => {
                    if let Some(state) = capture_window(window, memory.inner()) {
                        let _ = persist_window_state(window.app_handle(), &state);
                    }
                }
                _ => {}
            }
        })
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

    #[test]
    fn percent_decode_只解转义不碰加号() {
        assert_eq!(percent_decode("E%3A%2Fa%20b.png"), "E:/a b.png");
        assert_eq!(percent_decode("a+b.png"), "a+b.png");
        // 半截转义原样留着，不吞字符
        assert_eq!(percent_decode("x%2"), "x%2");
    }

    #[test]
    fn save_asset_从文档路径推目录() {
        let dir = temp_dir("asset");
        let doc = dir.join("note.md");
        fs::write(&doc, b"x").unwrap();
        let saved = save_asset(
            doc.to_string_lossy().to_string(),
            "a.png".into(),
            vec![1, 2, 3],
        )
        .unwrap();
        assert_eq!(Path::new(&saved), dir.join("assets").join("a.png"));
        assert_eq!(fs::read(&saved).unwrap(), vec![1, 2, 3]);
    }

    #[test]
    fn save_asset_拒绝相对路径() {
        // 相对路径会按进程当前目录解析，图就跑进 src-tauri 里去了
        assert!(save_asset("note.md".into(), "a.png".into(), vec![]).is_err());
    }

    #[test]
    fn image_mime_只认图片后缀() {
        assert_eq!(image_mime(Path::new("a/b/c.png")), Some("image/png"));
        assert_eq!(image_mime(Path::new("c.JPG")), Some("image/jpeg"));
        assert_eq!(image_mime(Path::new("c.svg")), Some("image/svg+xml"));
        assert_eq!(image_mime(Path::new("c.md")), None);
        assert_eq!(image_mime(Path::new("noext")), None);
    }

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("tailpiece-test-{tag}"));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn sample_prefs() -> Prefs {
        Prefs {
            last_file: Some("C:/a.md".into()),
            dark: false,
            recent: vec![RecentFile {
                path: "C:/a.md".into(),
                name: "a.md".into(),
                at: 1.0,
            }],
            window: Some(WindowState {
                w: 1080.0,
                h: 760.0,
                x: 20.0,
                y: 30.0,
                maximized: false,
            }),
            find_regex: true,
            view_mode: Some("source".into()),
            font_size: Some(18.0),
            measure: Some(52.0),
            show_tail: Some(false),
            autosave: Some(true),
            autosave_delay: Some(1200.0),
        }
    }

    #[test]
    fn atomic_write_keeps_bytes_exactly() {
        let dir = temp_dir("atomic");
        let file = dir.join("a.md");
        // 故意不写末行换行、带 CRLF 与尾随空格：一个字都不能被改
        let original = "# 标题\\r\\n正文有尾随空格   \\r\\n没有末行换行";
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

    #[test]
    fn old_config_without_new_fields_loads() {
        let old = r#"{"lastFile":"C:/a.md","dark":true,"focus":false}"#;
        let prefs = parse_prefs(old).unwrap();
        assert_eq!(prefs.last_file.as_deref(), Some("C:/a.md"));
        assert!(prefs.dark);
        assert!(prefs.recent.is_empty());
        assert!(prefs.window.is_none());
        assert!(!prefs.find_regex);
        assert!(prefs.view_mode.is_none());
    }

    #[test]
    fn empty_or_missing_config_is_default() {
        assert_eq!(parse_prefs("").unwrap(), Prefs::default());
        assert_eq!(parse_prefs("  \n\t").unwrap(), Prefs::default());
        let dir = temp_dir("prefs-missing");
        assert_eq!(read_prefs_file(&dir.join("nope.json")).unwrap(), Prefs::default());
    }

    #[test]
    fn corrupt_config_falls_back_and_is_backed_up() {
        let dir = temp_dir("prefs-corrupt");
        let file = dir.join("prefs.json");
        fs::write(&file, "{ 这不是 json").unwrap();
        assert!(parse_prefs("{ 这不是 json").is_err());
        assert_eq!(read_prefs_file(&file).unwrap(), Prefs::default());
        assert!(dir.join("prefs.json.bak").exists(), "坏配置应留档");
        assert!(!file.exists(), "坏配置不该留在原位置");
    }

    #[test]
    fn prefs_serialize_with_camel_case_keys() {
        let text = serde_json::to_string(&sample_prefs()).unwrap();
        for key in [
            "\"lastFile\"",
            "\"recent\"",
            "\"window\"",
            "\"maximized\"",
            "\"findRegex\"",
            "\"viewMode\"",
        ] {
            assert!(text.contains(key), "缺字段 {key}：{text}");
        }
        assert!(!text.contains("last_file"));
        let back: Prefs = serde_json::from_str(&text).unwrap();
        assert_eq!(back, sample_prefs());
    }

    #[test]
    fn unknown_fields_do_not_break_loading() {
        let prefs = parse_prefs(r#"{"dark":true,"fromTheFuture":123}"#).unwrap();
        assert!(prefs.dark);
        assert_eq!(prefs.recent.len(), 0);
    }

    #[test]
    fn window_state_roundtrip() {
        let state = WindowState {
            w: 1280.0,
            h: 800.0,
            x: -40.0,
            y: 12.0,
            maximized: true,
        };
        let text = serde_json::to_string(&state).unwrap();
        assert_eq!(serde_json::from_str::<WindowState>(&text).unwrap(), state);
        // 缺字段的旧数据也能读
        let partial: WindowState = serde_json::from_str(r#"{"w":900,"h":600}"#).unwrap();
        assert_eq!(partial.x, 0.0);
        assert!(!partial.maximized);
    }

    #[test]
    fn partial_save_keeps_untouched_fields() {
        let mut base = sample_prefs();
        let patch: PrefsPatch = serde_json::from_str(r#"{"dark":true}"#).unwrap();
        patch.apply(&mut base);
        assert!(base.dark);
        assert_eq!(base.last_file.as_deref(), Some("C:/a.md"));
        assert_eq!(base.recent.len(), 1);
        assert!(base.window.is_some());
        assert!(base.find_regex);
    }

    #[test]
    fn patch_null_clears_optional_fields() {
        let mut base = sample_prefs();
        let patch: PrefsPatch = serde_json::from_str(r#"{"lastFile":null,"window":null}"#).unwrap();
        patch.apply(&mut base);
        assert!(base.last_file.is_none());
        assert!(base.window.is_none());
        // 没提到的字段照旧
        assert_eq!(base.recent.len(), 1);
    }

    #[test]
    fn normalize_caps_recent_and_drops_empty_paths() {
        let mut prefs = Prefs::default();
        prefs.recent = (0..20)
            .map(|i| RecentFile {
                path: format!("{i}.md"),
                name: format!("{i}.md"),
                at: f64::from(i),
            })
            .collect();
        prefs.recent.push(RecentFile::default());
        normalize_prefs(&mut prefs);
        assert_eq!(prefs.recent.len(), RECENT_MAX);
        assert!(prefs.recent.iter().all(|item| !item.path.is_empty()));
    }

    #[test]
    fn view_mode_is_whitelisted_and_optional() {
        let dir = temp_dir("prefs-view-mode");
        let file = dir.join("prefs.json");

        // 合法值原样往返
        let mut prefs = Prefs::default();
        prefs.view_mode = Some("source".into());
        write_prefs(&file, &prefs).unwrap();
        assert_eq!(
            read_prefs_file(&file).unwrap().view_mode.as_deref(),
            Some("source")
        );

        // 手改配置写错：读出来当缺省，不报错
        let mut hacked = Prefs::default();
        hacked.view_mode = Some("hacker".into());
        fs::write(&file, serde_json::to_string(&hacked).unwrap()).unwrap();
        assert!(read_prefs_file(&file).unwrap().view_mode.is_none());

        // 老配置完全没有这个字段
        fs::write(&file, r#"{"lastFile":"C:/a.md","dark":true,"focus":false}"#).unwrap();
        assert!(read_prefs_file(&file).unwrap().view_mode.is_none());
    }

    #[test]
    fn settings_roundtrip_keeps_values() {
        let dir = temp_dir("prefs-settings");
        let file = dir.join("prefs.json");
        let prefs = sample_prefs();
        write_prefs(&file, &prefs).unwrap();
        let read = read_prefs_file(&file).unwrap();
        assert_eq!(read.font_size, Some(18.0));
        assert_eq!(read.measure, Some(52.0));
        assert_eq!(read.show_tail, Some(false));
        assert_eq!(read.autosave, Some(true));
        assert_eq!(read.autosave_delay, Some(1200.0));

        // 落盘用 camelCase，前端读得懂
        let value = serde_json::to_value(&prefs).unwrap();
        for key in ["fontSize", "measure", "showTail", "autosave", "autosaveDelay"] {
            assert!(value.get(key).is_some(), "配置里缺 {key}");
        }
    }

    #[test]
    fn normalize_clears_out_of_range_settings() {
        let mut prefs = Prefs {
            font_size: Some(40.0),
            measure: Some(1.0),
            show_tail: Some(true),
            autosave_delay: Some(f64::NAN),
            ..Prefs::default()
        };
        normalize_prefs(&mut prefs);
        assert!(prefs.font_size.is_none());
        assert!(prefs.measure.is_none());
        assert!(prefs.autosave_delay.is_none());
        // 合法开关不受影响
        assert_eq!(prefs.show_tail, Some(true));

        // 区间内的值原样留着
        let mut ok = Prefs {
            font_size: Some(13.0),
            measure: Some(64.0),
            autosave_delay: Some(200.0),
            ..Prefs::default()
        };
        normalize_prefs(&mut ok);
        assert_eq!(ok.font_size, Some(13.0));
        assert_eq!(ok.measure, Some(64.0));
        assert_eq!(ok.autosave_delay, Some(200.0));
    }

    #[test]
    fn old_config_without_settings_fields_loads() {
        let dir = temp_dir("prefs-settings-old");
        let file = dir.join("prefs.json");
        // M3 之前的配置里完全没有这四个字段
        fs::write(
            &file,
            r#"{"lastFile":"C:/a.md","dark":true,"focus":false,"findRegex":true}"#,
        )
        .unwrap();
        let read = read_prefs_file(&file).unwrap();
        assert!(read.font_size.is_none());
        assert!(read.measure.is_none());
        assert!(read.show_tail.is_none());
        assert!(read.autosave.is_none());
        assert!(read.autosave_delay.is_none());
        assert_eq!(read.last_file.as_deref(), Some("C:/a.md"));

        // 只带一部分设置：缺的照样是 None，不缺的不报错
        fs::write(&file, r#"{"fontSize":19,"showTail":true}"#).unwrap();
        let part = read_prefs_file(&file).unwrap();
        assert_eq!(part.font_size, Some(19.0));
        assert_eq!(part.show_tail, Some(true));
        assert!(part.measure.is_none());
        assert!(part.autosave.is_none());
        assert!(part.autosave_delay.is_none());
    }

    #[test]
    fn autosave_toggle_roundtrip_and_omitted_when_unset() {
        let dir = temp_dir("prefs-autosave");
        let file = dir.join("prefs.json");

        // 关掉自动保存也要能存住（false 不能和「没设置过」混为一谈）
        let mut prefs = sample_prefs();
        prefs.autosave = Some(false);
        write_prefs(&file, &prefs).unwrap();
        assert_eq!(read_prefs_file(&file).unwrap().autosave, Some(false));

        // 没设置过就不写这个键，老前端读到的是 undefined 而不是 null
        let mut unset = sample_prefs();
        unset.autosave = None;
        let value = serde_json::to_value(&unset).unwrap();
        assert!(value.get("autosave").is_none());
    }

    #[test]
    fn patch_applies_settings_and_keeps_others() {
        let mut base = sample_prefs();
        let patch: PrefsPatch =
            serde_json::from_str(r#"{"fontSize":20,"showTail":true,"autosave":false}"#).unwrap();
        patch.apply(&mut base);
        assert_eq!(base.font_size, Some(20.0));
        assert_eq!(base.show_tail, Some(true));
        assert_eq!(base.autosave, Some(false));
        // 没提到的字段照旧
        assert_eq!(base.measure, Some(52.0));
        assert_eq!(base.autosave_delay, Some(1200.0));
        assert_eq!(base.view_mode.as_deref(), Some("source"));
        // 越界补丁写进去后由 normalize 清掉，不 panic
        let bad: PrefsPatch = serde_json::from_str(r#"{"fontSize":999}"#).unwrap();
        bad.apply(&mut base);
        normalize_prefs(&mut base);
        assert!(base.font_size.is_none());
    }

    #[test]
    fn sanitize_rejects_garbage_geometry() {
        let base = WindowState {
            w: 1000.0,
            h: 700.0,
            x: 0.0,
            y: 0.0,
            maximized: false,
        };
        assert!(sanitize_window_state(base.clone()).is_some());
        assert!(sanitize_window_state(WindowState {
            w: f64::NAN,
            ..base.clone()
        })
        .is_none());
        assert!(sanitize_window_state(WindowState {
            w: 0.0,
            ..base.clone()
        })
        .is_none());
        assert!(sanitize_window_state(WindowState {
            x: 1.0e6,
            ..base
        })
        .is_none());
    }

    #[test]
    fn position_is_only_restored_when_visible() {
        let screens = [(0.0, 0.0, 1920.0, 1080.0)];
        assert!(visible_on_screens((100.0, 100.0, 800.0, 600.0), &screens));
        // 只露出右下角一部分：还能抓得到，算可见
        assert!(visible_on_screens((1800.0, 1000.0, 800.0, 600.0), &screens));
        // 显示器拔了/坐标乱飞：别把窗口丢到屏外
        assert!(!visible_on_screens((5000.0, 5000.0, 800.0, 600.0), &screens));
        assert!(!visible_on_screens((0.0, 0.0, 800.0, 600.0), &[]));
    }

    #[test]
    fn oversized_saved_window_is_clamped_to_screen() {
        let mut state = WindowState {
            w: 4000.0,
            h: 3000.0,
            x: 0.0,
            y: 0.0,
            maximized: false,
        };
        fit_size(&mut state, &[(0.0, 0.0, 1920.0, 1080.0)]);
        assert_eq!(state.w, 1920.0);
        assert_eq!(state.h, 1080.0);
    }
}
