use crate::{
    err,
    host::Client,
    terminal_poll::{PollPace, StreamControl},
    window_geometry::{self, Area, Geometry},
    Result,
};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    sync::{atomic::AtomicBool, Arc, Mutex, RwLock},
    thread,
    time::Instant,
};
use tauri::{
    ipc::{Channel, InvokeResponseBody},
    Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

#[cfg(test)]
mod startup_tests;

#[derive(Default)]
struct Startup {
    ready: std::sync::OnceLock<Arc<Connected>>,
    last_failure: Mutex<Option<(Instant, String)>>,
}

impl Startup {
    // Blocking pool only. Collapse concurrent callers, including failures:
    // queued snapshot polls must not each start another election.
    fn get(&self, engine: Option<&std::path::Path>) -> Result<Arc<Connected>> {
        self.get_with(Instant::now, || Connected::open(engine))
    }

    fn get_with(
        &self,
        now: impl Fn() -> Instant,
        open: impl FnOnce() -> Result<Connected>,
    ) -> Result<Arc<Connected>> {
        let mut failure = self.last_failure.lock().map_err(err)?;
        if let Some(ready) = self.ready.get() {
            return Ok(Arc::clone(ready));
        }
        if let Some((at, message)) = failure.as_ref() {
            if now().duration_since(*at) < std::time::Duration::from_secs(2) {
                return Err(message.clone());
            }
        }
        match open() {
            Ok(connected) => Ok(Arc::clone(self.ready.get_or_init(|| Arc::new(connected)))),
            Err(message) => {
                *failure = Some((now(), message.clone()));
                Err(message)
            }
        }
    }
}

pub(crate) struct Connected {
    _leases: Vec<std::fs::File>,
    /// The conversation host; replaced when the user moves conversations onto this build's
    /// engine (`host_restart`).
    client: RwLock<Client>,
    /// A separate services host when the conversation host cannot serve this build.
    companion_services: Option<Client>,
    drafts: Mutex<crate::registry::Registry>,
}

pub(crate) struct Desktop {
    startup: Arc<Startup>,
    project_aliases: Arc<Mutex<HashMap<String, String>>>,
    streams: Mutex<HashMap<String, Arc<StreamControl>>>,
    geometry: Mutex<HashMap<String, Geometry>>,
    /// The engine this launch found, for a host started later in the session.
    pub(crate) engine: Option<std::path::PathBuf>,
    pub(crate) restarting: AtomicBool,
}
impl Connected {
    fn open(engine: Option<&std::path::Path>) -> Result<Self> {
        let dir = crate::host::data_dir()?;
        let mut leases = vec![crate::desktop_lifetime::attach(&dir).map_err(err)?];
        let (client, capabilities) = Client::connect_with_capabilities(engine, &dir)?;
        let companion_services = if crate::host::can_share_services(&capabilities)
            && std::env::var("WRONGSTACK_DESKTOP_USE_COMPANION_HOST").as_deref() != Ok("1")
        {
            None
        } else {
            // Keep old hosts and their live PTYs intact while adding project/profile services.
            let companion = dir
                .join("project-services-v1")
                .join(crate::host::engine_build());
            leases.push(crate::desktop_lifetime::attach(&companion).map_err(err)?);
            Some(Client::connect_at(engine, &companion)?)
        };
        Ok(Self {
            _leases: leases,
            client: RwLock::new(client),
            companion_services,
            drafts: Mutex::new(crate::registry::Registry::open(&dir)?),
        })
    }
    pub(crate) fn client(&self) -> Client {
        match self.client.read() {
            Ok(client) => client.clone(),
            Err(poisoned) => poisoned.into_inner().clone(),
        }
    }
    pub(crate) fn replace_client(&self, client: Client) {
        match self.client.write() {
            Ok(mut current) => *current = client,
            Err(poisoned) => *poisoned.into_inner() = client,
        }
    }
}
impl Desktop {
    pub(crate) async fn connected(&self) -> Result<Arc<Connected>> {
        if let Some(ready) = self.startup.ready.get() {
            return Ok(Arc::clone(ready));
        }
        let startup = Arc::clone(&self.startup);
        let engine = self.engine.clone();
        tauri::async_runtime::spawn_blocking(move || startup.get(engine.as_deref()))
            .await
            .map_err(err)?
    }
    /// Ends every terminal stream: they read from the host being replaced.
    pub(crate) fn cancel_streams(&self) {
        if let Ok(streams) = self.streams.lock() {
            for control in streams.values() {
                control.stop();
            }
        }
    }
}
/** Logical work areas of the connected monitors, for deciding where a window may reopen. */
fn monitor_areas(monitors: Vec<tauri::Monitor>) -> Vec<Area> {
    monitors
        .iter()
        .map(|monitor| {
            let scale = monitor.scale_factor();
            let area = monitor.work_area();
            let position = area.position.to_logical::<f64>(scale);
            let size = area.size.to_logical::<f64>(scale);
            Area {
                x: position.x,
                y: position.y,
                width: size.width,
                height: size.height,
            }
        })
        .collect()
}
/** The saved placement for a window label that still fits on a connected monitor. */
fn saved_geometry(app: &tauri::AppHandle, label: &str) -> Option<Geometry> {
    let key = window_geometry::key(label)?;
    let saved = *app.state::<Desktop>().geometry.lock().ok()?.get(&key)?;
    window_geometry::restorable(&saved, &monitor_areas(app.available_monitors().ok()?))
}
/** Records a window's current placement; a maximized window keeps its last normal bounds. */
fn remember_geometry(window: &tauri::Window) {
    let Some(key) = window_geometry::key(window.label()) else {
        return;
    };
    if window.is_minimized().unwrap_or(true) {
        return;
    }
    let Some(state) = window.app_handle().try_state::<Desktop>() else {
        return;
    };
    let Ok(mut map) = state.geometry.lock() else {
        return;
    };
    let maximized = window.is_maximized().unwrap_or(false);
    let scale = window.scale_factor().unwrap_or(1.0);
    let (Ok(position), Ok(size)) = (window.outer_position(), window.inner_size()) else {
        return;
    };
    let position = position.to_logical::<f64>(scale);
    let size = size.to_logical::<f64>(scale);
    let previous = map.get(&key).copied();
    let next = match (maximized, previous) {
        (true, Some(normal)) => Geometry {
            maximized: true,
            updated_at: crate::now(),
            ..normal
        },
        _ => Geometry {
            x: position.x,
            y: position.y,
            width: size.width,
            height: size.height,
            maximized,
            updated_at: crate::now(),
        },
    };
    map.insert(key, next);
}
pub(crate) fn persist_geometry(app: &tauri::AppHandle) {
    let Some(state) = app.try_state::<Desktop>() else {
        return;
    };
    let Ok(map) = state.geometry.lock() else {
        return;
    };
    if let Ok(dir) = crate::host::data_dir() {
        let _ = window_geometry::save(&dir, &map);
    }
}
pub(crate) fn trusted(window: &WebviewWindow) -> Result<()> {
    if window.label() == "main" || window.label().starts_with("project-") {
        Ok(())
    } else {
        Err("This webview has no desktop capabilities".into())
    }
}
/// Whether dictation can start on this machine (recognizer, language, privacy setting).
#[tauri::command]
async fn speech_status(window: WebviewWindow) -> Result<Value> {
    trusted(&window)?;
    tauri::async_runtime::spawn_blocking(crate::speech::status)
        .await
        .map_err(err)
}
/// Starts dictation; recognized text streams to `channel` until it is stopped or ends.
#[tauri::command]
fn speech_start(window: WebviewWindow, channel: Channel<Value>) -> Result<()> {
    trusted(&window)?;
    crate::speech::start(channel)
}
#[tauri::command]
fn speech_stop(window: WebviewWindow) -> Result<Value> {
    trusted(&window)?;
    crate::speech::stop()
}
#[tauri::command]
async fn host_request(
    window: WebviewWindow,
    state: State<'_, Desktop>,
    method: String,
    params: Value,
) -> Result<Value> {
    trusted(&window)?;
    // Endpoints contain access tokens and are consumed only inside the native boundary.
    if ![
        "snapshot",
        "project.register",
        "project-menu.remove",
        "project-menu.move",
        "project.open",
        "project.status",
        "project.events",
        "project.send",
        "project.http",
        "profile.open",
        "profile.status",
        "profile.events",
        "profile.send",
        "profile.http",
        "session.open",
        "session.restore",
        "session.reconnect",
        "session.prewarm",
        "session.read",
        "session.write",
        "session.resize",
        "session.kill",
        "session.remove",
        "session.rename",
        "session.prompt-variant",
        "engine.send",
        "engine.http",
        "engine.events",
        "engine.identity",
        "engine.browser_frame",
        "settings.save",
        "draft.save",
        "draft.get",
        "draft.revisions",
        "draft.replace",
        "draft.object",
        "form-draft.get",
        "form-draft.save",
        "profile-draft.get",
        "profile-draft.save",
        "profile-draft.list",
        "file-drafts.list",
    ]
    .contains(&method.as_str())
    {
        return Err("Method unavailable to shell".into());
    }
    let connected = state.connected().await?;
    let client = connected.client();
    let services = connected
        .companion_services
        .clone()
        .unwrap_or_else(|| client.clone());
    let aliases = Arc::clone(&state.project_aliases);
    let terminal_id = if matches!(method.as_str(), "session.write" | "session.resize") {
        params["id"].as_str().map(ToOwned::to_owned)
    } else {
        None
    };
    let result = tauri::async_runtime::spawn_blocking(move || {
        let drafts = &connected.drafts;
        if method == "snapshot" || method == "project.register" || method.starts_with("project-menu.") {
            let dir = drafts.lock().map_err(err)?.dir.clone();
            return crate::project_menu::request(&dir, &method, &params, |method, params| {
                client.call(method, params)
            });
        }
        if method == "profile-draft.get" || method == "profile-draft.save" {
            let registry = drafts.lock().map_err(err)?;
            let key = crate::sessions::field(&params, "formKey")?;
            if method == "profile-draft.get" { return registry.profile_form_draft(key); }
            let expected = params["expectedRevision"].as_i64().filter(|value| *value >= 0).ok_or("Missing profile draft revision")?;
            let value = params.get("value").ok_or("Missing profile draft value")?;
            return Ok(json!({"revision":registry.save_profile_form_draft(key, value, expected)?}));
        }
        if method == "profile-draft.list" {
            return drafts.lock().map_err(err)?.profile_form_drafts();
        }
        if method == "file-drafts.list" {
            return drafts.lock().map_err(err)?.file_drafts(crate::sessions::field(&params, "projectId")?);
        }
        if method == "session.restore" {
            if !crate::host::can_share_services(&client.call("ping", json!({}))?) {
                return Err("The running session host uses an older engine. Keep reading history, or use Restart engine in the notice above before resuming or forking.".into());
            }
            // A dedicated command fails closed on older hosts, unlike optional
            // session.open fields that an old binary could silently ignore.
            return client.call(&method, params);
        }
        if method == "form-draft.get" || method == "form-draft.save" {
            let registry = drafts.lock().map_err(err)?;
            let project_id = crate::sessions::field(&params, "projectId")?;
            let form_key = crate::sessions::field(&params, "formKey")?;
            if method == "form-draft.get" {
                return registry.form_draft(project_id, form_key);
            }
            let expected = params["expectedRevision"]
                .as_i64()
                .filter(|value| *value >= 0)
                .ok_or("Missing form draft revision")?;
            let value = params.get("value").ok_or("Missing form draft value")?;
            let revision = registry.save_form_draft(project_id, form_key, value, expected)?;
            return Ok(json!({"revision":revision}));
        }
        if method == "draft.object" {
            let registry = drafts.lock().map_err(err)?;
            return registry.draft_object(
                crate::sessions::field(&params, "id")?,
                params["part"].as_str().ok_or("Missing draft part")?,
            );
        }
        if method == "draft.get"
            || method == "draft.save"
            || method == "draft.revisions"
            || method == "draft.replace"
        {
            let registry = drafts.lock().map_err(err)?;
            let id = crate::sessions::field(&params, "id")?;
            if method == "draft.get" {
                return registry.draft_snapshot(id);
            }
            if method == "draft.revisions" {
                return registry.draft_revisions(id);
            }
            if method == "draft.replace" {
                return registry.replace_draft_checked(
                    id,
                    &params["draft"],
                    &params["expectedRevisions"],
                );
            }
            let text = params["text"].as_str().ok_or("Missing draft text")?;
            let expected = params["expectedRevision"]
                .as_i64()
                .filter(|value| *value >= 0)
                .ok_or("Missing draft revision")?;
            let revision = registry.save_draft_checked(
                id,
                params["part"].as_str().unwrap_or("text"),
                text,
                expected,
            )?;
            return Ok(json!({"revision":revision}));
        }
        if method.starts_with("profile.") {
            return services.call(&method, params);
        }
        if method.starts_with("project.") && method != "project.register" {
            let mut params = params;
            if client.endpoint.pid != services.endpoint.pid {
                let id = params["projectId"]
                    .as_str()
                    .ok_or("Missing project identity")?
                    .to_owned();
                let mut aliases = aliases.lock().map_err(err)?;
                let mapped = if let Some(mapped) = aliases.get(&id) {
                    mapped.clone()
                } else {
                    let snapshot = client.call("snapshot", json!({}))?;
                    let root = snapshot["projects"]
                        .as_array()
                        .and_then(|projects| projects.iter().find(|project| project["id"] == id))
                        .and_then(|project| project["root"].as_str())
                        .ok_or("Unknown project")?;
                    let registered = services.call("project.register", json!({"root":root}))?;
                    let mapped = registered["id"]
                        .as_str()
                        .ok_or("Missing registered project identity")?
                        .to_owned();
                    aliases.insert(id, mapped.clone());
                    mapped
                };
                params["projectId"] = json!(mapped);
            }
            return services.call(&method, params);
        }
        client.call(&method, params)
    })
    .await
    .map_err(err)?;
    if let Some(id) = terminal_id.filter(|_| result.is_ok()) {
        if let Ok(streams) = state.streams.lock() {
            for stream in streams.values().filter(|stream| stream.id == id) {
                stream.input();
            }
        }
    }
    result
}
#[tauri::command]
async fn choose_project(window: WebviewWindow) -> Result<Option<String>> {
    trusted(&window)?;
    let folder = rfd::AsyncFileDialog::new()
        .set_title("Add a project to WrongStack")
        .pick_folder()
        .await;
    Ok(folder.map(|p| p.path().to_string_lossy().into_owned()))
}
#[tauri::command]
async fn open_preview(window: WebviewWindow, url: String, devtools: Option<bool>) -> Result<()> {
    trusted(&window)?;
    let url: tauri::Url = url.parse().map_err(err)?;
    if !["http", "https"].contains(&url.scheme())
        || ![Some("localhost"), Some("127.0.0.1"), Some("[::1]")].contains(&url.host_str())
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("Preview URL must use HTTP(S) on localhost".into());
    }
    let child = WebviewWindowBuilder::new(
        window.app_handle(),
        format!("preview-{}", uuid::Uuid::new_v4()),
        WebviewUrl::External(url),
    )
    .title("WrongStack — Local Preview")
    .inner_size(1100., 800.)
    // A private profile: cookies and storage are not shared with other previews or kept after
    // the window closes.
    .incognito(true)
    .build()
    .map_err(err)?;
    if devtools == Some(true) {
        child.open_devtools();
    }
    Ok(())
}
#[tauri::command]
async fn open_external(window: WebviewWindow, url: String) -> Result<()> {
    trusted(&window)?;
    let url: tauri::Url = url.parse().map_err(err)?;
    if !["http", "https"].contains(&url.scheme())
        || url.host_str().is_none()
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err("External links must use HTTP(S) without credentials".into());
    }
    // The default browser opens it; the privileged webview stays local.
    open_in_browser(url.as_str())
}
/// Windows: `explorer.exe <url>` silently drops any URL with a query string, so the
/// subscription sign-in page (and most links) never opened. ShellExecute hands the URL to the
/// default browser as it is.
#[cfg(target_os = "windows")]
fn open_in_browser(url: &str) -> Result<()> {
    use windows::core::{w, HSTRING, PCWSTR};
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;
    let target = HSTRING::from(url);
    // SAFETY: every string argument is a NUL-terminated wide string that outlives the call.
    let result = unsafe {
        ShellExecuteW(
            None,
            w!("open"),
            &target,
            PCWSTR::null(),
            PCWSTR::null(),
            SW_SHOWNORMAL,
        )
    };
    // ShellExecute reports success with a value above 32.
    if result.0 as isize <= 32 {
        return Err(format!(
            "Could not open the browser (ShellExecute {})",
            result.0 as isize
        )
        .into());
    }
    Ok(())
}
/// A single URL argument, never a shell command.
#[cfg(not(target_os = "windows"))]
fn open_in_browser(url: &str) -> Result<()> {
    #[cfg(target_os = "macos")]
    let mut command = std::process::Command::new("open");
    #[cfg(not(target_os = "macos"))]
    let mut command = std::process::Command::new("xdg-open");
    let mut child = command.arg(url).spawn().map_err(err)?;
    thread::spawn(move || {
        let _ = child.wait();
    });
    Ok(())
}
#[tauri::command]
async fn open_project_window(window: WebviewWindow, id: String) -> Result<()> {
    trusted(&window)?;
    uuid::Uuid::parse_str(&id).map_err(err)?;
    let label = format!("project-{id}");
    if let Some(existing) = window.app_handle().get_webview_window(&label) {
        return existing.set_focus().map_err(err);
    }
    let saved = saved_geometry(window.app_handle(), &label);
    let builder = WebviewWindowBuilder::new(
        window.app_handle(),
        label,
        WebviewUrl::App(format!("index.html?project={id}").into()),
    )
    .title("WrongStack — Project")
    .disable_drag_drop_handler()
    .min_inner_size(window_geometry::MIN_WIDTH, window_geometry::MIN_HEIGHT);
    match saved {
        Some(g) => builder
            .inner_size(g.width, g.height)
            .position(g.x, g.y)
            .maximized(g.maximized),
        None => builder.inner_size(1360., 900.),
    }
    .build()
    .map_err(err)?;
    Ok(())
}
#[tauri::command]
fn terminal_stream(
    window: WebviewWindow,
    state: State<'_, Desktop>,
    id: String,
    subscription: String,
    channel: Channel<InvokeResponseBody>,
) -> Result<()> {
    trusted(&window)?;
    uuid::Uuid::parse_str(&subscription).map_err(err)?;
    // Terminal subscriptions are synchronous and follow the first snapshot.
    let client = state
        .startup
        .ready
        .get()
        .ok_or("Session host is still starting")?
        .client();
    let control = Arc::new(StreamControl::new(id));
    let key = format!("{}:{subscription}", window.label());
    if let Some(previous) = state
        .streams
        .lock()
        .map_err(err)?
        .insert(key.clone(), Arc::clone(&control))
    {
        previous.stop();
    }
    let app = window.app_handle().clone();
    thread::spawn(move || {
        let mut offset: Option<u64> = None;
        let mut pace = PollPace::new();
        let mut deadline = Instant::now();
        while let Some(input) = control.wait_to_read(deadline) {
            if input {
                pace.input(Instant::now());
            }
            match client.call("session.read", json!({"id":control.id,"offset":offset})) {
                Ok(result) => {
                    let next = result["offset"].as_u64().unwrap_or(0);
                    let bytes = result["bytes"]
                        .as_array()
                        .map(|a| {
                            a.iter()
                                .filter_map(|b| b.as_u64().map(|b| b as u8))
                                .collect::<Vec<_>>()
                        })
                        .unwrap_or_default();
                    offset = Some(next);
                    let output = !bytes.is_empty();
                    if output {
                        control.chunk_sent();
                        if channel.send(InvokeResponseBody::Raw(bytes)).is_err() {
                            break;
                        }
                    }
                    let now = Instant::now();
                    deadline = now
                        + pace.after_read(
                            now,
                            output,
                            next < result["end"].as_u64().unwrap_or(next),
                        );
                }
                Err(_) => break,
            }
        }
        if let Some(state) = app.try_state::<Desktop>() {
            if let Ok(mut streams) = state.streams.lock() {
                if streams
                    .get(&key)
                    .is_some_and(|current| Arc::ptr_eq(current, &control))
                {
                    streams.remove(&key);
                }
            }
        }
    });
    Ok(())
}
#[tauri::command]
fn terminal_stop(
    window: WebviewWindow,
    state: State<'_, Desktop>,
    subscription: String,
) -> Result<()> {
    trusted(&window)?;
    if let Some(control) = state
        .streams
        .lock()
        .map_err(err)?
        .remove(&format!("{}:{subscription}", window.label()))
    {
        control.stop();
    }
    Ok(())
}
#[tauri::command]
fn terminal_ack(
    window: WebviewWindow,
    state: State<'_, Desktop>,
    subscription: String,
) -> Result<()> {
    trusted(&window)?;
    if let Some(stream) = state
        .streams
        .lock()
        .map_err(err)?
        .get(&format!("{}:{subscription}", window.label()))
    {
        stream.acknowledge();
    }
    Ok(())
}
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(crate::update::UpdateState::default())
        .setup(|app| {
            let development = std::env::var_os("WRONGSTACK_DESKTOP_BUN").is_some()
                && std::env::var_os("WRONGSTACK_DESKTOP_ENTRY").is_some();
            let engine = if development || std::env::var_os("WRONGSTACK_DESKTOP_ENGINE").is_some() {
                None
            } else {
                let mut candidates = Vec::new();
                if let Ok(exe) = std::env::current_exe() {
                    if let Some(parent) = exe.parent() {
                        candidates.push(parent.join(crate::host::ENGINE_FILE_NAME));
                    }
                }
                if let Ok(resources) = app.path().resource_dir() {
                    candidates.push(resources.join(crate::host::ENGINE_FILE_NAME));
                }
                candidates
                    .into_iter()
                    .find(|path| path.is_absolute() && path.is_file())
            };
            let dir = crate::host::data_dir().map_err(std::io::Error::other)?;
            let startup = Arc::new(Startup::default());
            app.manage(Desktop {
                startup: Arc::clone(&startup),
                project_aliases: Arc::new(Mutex::new(HashMap::new())),
                streams: Mutex::new(HashMap::new()),
                geometry: Mutex::new(window_geometry::load(&dir)),
                engine: engine.clone(),
                restarting: AtomicBool::new(false),
            });
            // File leases, Windows staging, host probes and SQLite can all block.
            // Let the window pump events while early commands join the same attempt.
            tauri::async_runtime::spawn_blocking(move || {
                if let Err(error) = startup.get(engine.as_deref()) {
                    eprintln!("Desktop startup: {error}");
                }
            });
            // The main window reopens where it was, unless that display is gone.
            if let (Some(main), Some(g)) = (
                app.get_webview_window("main"),
                saved_geometry(app.handle(), "main"),
            ) {
                let _ = main.set_size(tauri::LogicalSize::new(g.width, g.height));
                let _ = main.set_position(tauri::LogicalPosition::new(g.x, g.y));
                if g.maximized {
                    let _ = main.maximize();
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            match event {
                tauri::WindowEvent::Moved(_) | tauri::WindowEvent::Resized(_) => {
                    remember_geometry(window)
                }
                tauri::WindowEvent::CloseRequested { .. } => {
                    remember_geometry(window);
                    persist_geometry(window.app_handle());
                }
                _ => {}
            }
            if matches!(event, tauri::WindowEvent::Destroyed) {
                if let Some(state) = window.app_handle().try_state::<Desktop>() {
                    if let Ok(mut streams) = state.streams.lock() {
                        let prefix = format!("{}:", window.label());
                        streams.retain(|key, control| {
                            if key.starts_with(&prefix) {
                                control.stop();
                                false
                            } else {
                                true
                            }
                        });
                    }
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            host_request,
            choose_project,
            open_preview,
            open_external,
            open_project_window,
            terminal_stream,
            terminal_stop,
            terminal_ack,
            speech_status,
            speech_start,
            speech_stop,
            crate::update::update_check,
            crate::update::update_install,
            crate::host_restart::host_info,
            crate::host_restart::host_restart,
            crate::engine_cleanup::scan_orphan_engines,
            crate::engine_cleanup::stop_orphan_engine
        ])
        .run(tauri::generate_context!())
        .expect("WrongStack desktop runtime");
}
