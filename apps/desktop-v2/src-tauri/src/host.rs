//! Authenticated, non-HTTP loopback protocol. The host outlives every UI window.
use crate::{
    err,
    sessions::{hide, HostState},
    Result,
};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    fs::{File, OpenOptions},
    io::{BufRead, BufReader, ErrorKind, Read, Write},
    net::{TcpListener, TcpStream},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::Arc,
    thread,
    time::{Duration, Instant},
};
use uuid::Uuid;

pub const REQUEST_FRAME_BYTES: u64 = 20 * 1024 * 1024;
/// Persistent connections serve many sequential requests on one socket. Hosts that do
/// not report at least this version close after one response and churn Windows ports.
pub const TRANSPORT_VERSION: u64 = 2;
const RESPONSE_FRAME_BYTES: u64 = 24 * 1024 * 1024;
mod transport;
fn complete_frame(text: String, limit: u64) -> Result<String> {
    if text.len() as u64 > limit || !text.ends_with('\n') {
        return Err("Native transport frame exceeds its size limit or is incomplete".into());
    }
    Ok(text)
}
#[cfg(test)]
fn read_frame(reader: impl std::io::Read, limit: u64) -> Result<String> {
    let mut text = String::new();
    BufReader::new(reader)
        .take(limit + 1)
        .read_line(&mut text)
        .map_err(err)?;
    complete_frame(text, limit)
}
/// Next request frame on a persistent connection; `None` when the client closed or idled out.
fn read_frame_next(reader: &mut BufReader<TcpStream>, limit: u64) -> Result<Option<String>> {
    let mut text = String::new();
    match reader.by_ref().take(limit + 1).read_line(&mut text) {
        Ok(0) => Ok(None),
        Ok(_) => complete_frame(text, limit).map(Some),
        Err(error)
            if matches!(
                error.kind(),
                ErrorKind::WouldBlock
                    | ErrorKind::TimedOut
                    | ErrorKind::Interrupted
                    | ErrorKind::ConnectionReset
                    | ErrorKind::ConnectionAborted
                    | ErrorKind::BrokenPipe
                    | ErrorKind::UnexpectedEof
            ) =>
        {
            Ok(None)
        }
        Err(error) => Err(err(error)),
    }
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Endpoint {
    pub port: u16,
    pub token: String,
    pub pid: u32,
}
#[derive(Clone)]
pub struct Client {
    pub endpoint: Endpoint,
    pool: Arc<transport::ConnectionPool>,
}
impl Client {
    pub fn for_endpoint(endpoint: Endpoint) -> Self {
        Self {
            endpoint,
            pool: Arc::new(transport::ConnectionPool::new()),
        }
    }
}
pub fn engine_build() -> &'static str {
    option_env!("WRONGSTACK_DESKTOP_ENGINE_ID").unwrap_or("development")
}
/// The bundled runtime's file name. Installers place it beside the application executable
/// (Windows install folder, `/usr/bin` for deb/rpm, `Contents/MacOS` in the macOS bundle).
pub const ENGINE_FILE_NAME: &str = if cfg!(windows) {
    "wrongstack-engine.exe"
} else {
    "wrongstack-engine"
};
pub fn can_share_services(capabilities: &Value) -> bool {
    capabilities["projectApi"] == 1 && capabilities["engineBuild"].as_str() == Some(engine_build())
}
#[cfg(test)]
mod service_version_tests;
#[cfg(test)]
mod startup_tests;
#[cfg(test)]
mod transport_tests;
pub fn data_dir() -> Result<PathBuf> {
    if let Some(p) = std::env::var_os("WRONGSTACK_DESKTOP_DATA") {
        return Ok(PathBuf::from(p));
    }
    let var = |name: &str| std::env::var_os(name).filter(|value| !value.is_empty());
    Ok(data_root_for(std::env::consts::OS, var)?.join("WrongStack/desktop-v2-native"))
}
/// The per-user application data root each OS expects: `%LOCALAPPDATA%` on Windows,
/// `~/Library/Application Support` on macOS, `$XDG_DATA_HOME` (or `~/.local/share`) elsewhere.
fn data_root_for(os: &str, var: impl Fn(&str) -> Option<std::ffi::OsString>) -> Result<PathBuf> {
    if os == "windows" {
        return var("LOCALAPPDATA")
            .map(PathBuf::from)
            .ok_or_else(|| "Cannot locate user data directory (LOCALAPPDATA)".into());
    }
    if os != "macos" {
        // The XDG spec ignores a relative XDG_DATA_HOME.
        if let Some(xdg) = var("XDG_DATA_HOME").map(PathBuf::from) {
            if xdg.has_root() {
                return Ok(xdg);
            }
        }
    }
    let home = PathBuf::from(var("HOME").ok_or("Cannot locate user data directory (HOME)")?);
    Ok(if os == "macos" {
        home.join("Library/Application Support")
    } else {
        home.join(".local/share")
    })
}
#[cfg(test)]
mod data_root_tests {
    use super::*;
    fn env<'a>(
        pairs: &'a [(&'a str, &'a str)],
    ) -> impl Fn(&str) -> Option<std::ffi::OsString> + 'a {
        move |name| {
            pairs
                .iter()
                .find(|(key, _)| *key == name)
                .map(|(_, value)| value.into())
        }
    }
    #[test]
    fn each_platform_uses_its_own_per_user_data_root() {
        let vars = [
            ("LOCALAPPDATA", "C:/Users/a/AppData/Local"),
            ("HOME", "/home/a"),
            ("XDG_DATA_HOME", "/data/a"),
        ];
        assert_eq!(
            data_root_for("windows", env(&vars)).unwrap(),
            PathBuf::from("C:/Users/a/AppData/Local")
        );
        assert_eq!(
            data_root_for("macos", env(&vars)).unwrap(),
            PathBuf::from("/home/a/Library/Application Support")
        );
        assert_eq!(
            data_root_for("linux", env(&vars)).unwrap(),
            PathBuf::from("/data/a")
        );
    }
    #[test]
    fn linux_falls_back_to_local_share_and_ignores_a_relative_xdg_root() {
        let relative = [("HOME", "/home/a"), ("XDG_DATA_HOME", "data")];
        assert_eq!(
            data_root_for("linux", env(&relative)).unwrap(),
            PathBuf::from("/home/a/.local/share")
        );
        assert!(data_root_for("linux", env(&[])).is_err());
        assert!(data_root_for("windows", env(&[("HOME", "/home/a")])).is_err());
    }
}
pub fn protect_dir(dir: &std::path::Path) -> Result<()> {
    std::fs::create_dir_all(dir).map_err(err)?;
    #[cfg(windows)]
    {
        // Resolve the current SID, not a locale-dependent account name.
        let mut who = Command::new("whoami");
        who.args(["/user", "/fo", "csv", "/nh"]);
        hide(&mut who);
        let out = who.output().map_err(err)?;
        if !out.status.success() {
            return Err("Cannot resolve current Windows identity".into());
        }
        let text = String::from_utf8_lossy(&out.stdout);
        let sid = text
            .split(',')
            .nth(1)
            .ok_or("Missing Windows SID")?
            .trim()
            .trim_matches('"');
        if !sid.starts_with("S-1-") {
            return Err("Invalid Windows SID".into());
        }
        let mut acl = Command::new("icacls");
        acl.arg(dir)
            .args(["/inheritance:r", "/grant:r", &format!("*{sid}:(OI)(CI)F")]);
        hide(&mut acl);
        if !acl.output().map_err(err)?.status.success() {
            return Err("Cannot restrict session host data permissions".into());
        }
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(dir, std::fs::Permissions::from_mode(0o700)).map_err(err)?;
    }
    Ok(())
}
/// The executables the persistent session host, and the engines it spawns, run from.
///
/// Windows locks a running executable, so both run from a private copy: dev rebuilds and
/// installer updates can then replace the application and its bundled `wrongstack-engine.exe`
/// while sessions stay alive. Unix keeps the old inode alive for a running process, and a copy
/// taken out of a macOS bundle would carry the bundle's quarantine attribute without its
/// code-signing context, so the installed executables run directly there.
fn stage_session_host(dir: &Path, engine: Option<&Path>) -> Result<(PathBuf, Option<PathBuf>)> {
    let current = std::env::current_exe().map_err(err)?;
    if !cfg!(windows) {
        return Ok((current, engine.map(Path::to_path_buf)));
    }
    prune_exited_hosts(dir);
    prune_sibling_builds(dir);
    let host_bin = private_bin_dir(dir, "hosts")?;
    let host_exe = host_bin.join(SESSION_HOST_FILE_NAME);
    std::fs::copy(current, &host_exe).map_err(err)?;
    let engine = engine
        .map(|engine| stage_engine_in(&host_bin, engine))
        .transpose()?;
    Ok((host_exe, engine))
}
const SESSION_HOST_FILE_NAME: &str = "wrongstack-session-host.exe";
/// Removes the private copies left by hosts that have exited, so each launch does not leave
/// another copy of the application and its engine behind. Windows refuses to delete a running
/// executable: a host copy that cannot be deleted belongs to a live host, and its folder, with
/// the engine copy that host's next session starts from, is left alone. Once the host copy is
/// gone, a folder whose engine copy is still running is retried by a later launch. Runs under
/// `host.lock`, so no other launch is staging a host in this data folder meanwhile.
fn prune_exited_hosts(dir: &Path) {
    let Ok(entries) = std::fs::read_dir(dir.join("hosts")) else {
        return;
    };
    for entry in entries.flatten() {
        let bin = entry.path();
        let host = bin.join(SESSION_HOST_FILE_NAME);
        if host.is_file() && std::fs::remove_file(&host).is_err() {
            continue;
        }
        // The host is gone, so anything still running from its private engine copy is an
        // orphan: project daemons its engines started keep running, and newer clients keep
        // reusing them, until something ends them.
        #[cfg(windows)]
        {
            let engine = bin.join(ENGINE_FILE_NAME);
            if engine.is_file() && std::fs::remove_file(&engine).is_err() {
                let _ = crate::windows_process::stop_image(&engine);
            }
        }
        let _ = std::fs::remove_dir_all(&bin);
    }
}
/// Whether this launch ends the project-services host in another build's folder. A release
/// build retires the hosts of other builds: after an update no window of the old build is left
/// to use them, and nothing else stops them. Development builds retire nothing and are never
/// retired, and nothing is touched while another desktop process runs (it may be the build
/// that owns that host).
fn retires_sibling(own_build: &str, sibling_build: &str, another_desktop_running: bool) -> bool {
    own_build != "development"
        && sibling_build != "development"
        && sibling_build != own_build
        && !another_desktop_running
}
/// Every desktop build keeps its own project-services host folder
/// (`project-services-v1/<engine build>`) beside the main one, and a build only ever stages in
/// its own, so the copies an earlier build left would never be cleaned by it. Each sibling
/// folder is pruned too, unless its `host.lock` is held: that launch is staging a host right
/// now and its fresh folder must not be taken for an exited one.
fn prune_sibling_builds(dir: &Path) {
    let base = match dir.parent() {
        Some(parent) if parent.file_name().is_some_and(|n| n == COMPANION_ROOT) => {
            parent.parent().unwrap_or(dir)
        }
        _ => dir,
    };
    let companions = std::fs::read_dir(base.join(COMPANION_ROOT))
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.path());
    for sibling in std::iter::once(base.to_path_buf()).chain(companions) {
        if sibling == dir {
            continue;
        }
        let Ok(lock) = OpenOptions::new()
            .read(true)
            .write(true)
            .open(sibling.join("host.lock"))
        else {
            continue;
        };
        if lock.try_lock().is_ok() {
            if sibling != base {
                retire_sibling_host(&sibling);
            }
            prune_exited_hosts(&sibling);
            if sibling != base {
                prune_exited_build_journals(&sibling);
            }
        }
    }
}
/// Ends the project-services host of another build (see [`retires_sibling`]). Its identity is
/// proven by the host itself (`Client::load` checks the pid it answers with), never taken from
/// a `host.json` a reused pid could outlive.
fn retire_sibling_host(sibling: &Path) {
    #[cfg(windows)]
    {
        let Some(sibling_build) = sibling.file_name().and_then(|n| n.to_str()) else {
            return;
        };
        // Most historical builds have a host.json but no owner. Don't enumerate
        // processes or contact a potentially reused port for each abandoned build.
        if !matches!(owner_present(sibling), Ok(true)) {
            return;
        }
        let desktop = std::env::current_exe()
            .ok()
            .and_then(|exe| exe.file_name().map(|n| n.to_string_lossy().into_owned()));
        let another = desktop
            .map(|name| crate::windows_process::another_running(&name).unwrap_or(true))
            .unwrap_or(true);
        if !retires_sibling(engine_build(), sibling_build, another) {
            return;
        }
        if let Ok((client, _)) = Client::load(sibling) {
            let _ = crate::windows_process::stop_tree(client.endpoint.pid);
        }
    }
    #[cfg(not(windows))]
    let _ = sibling;
}
/// An earlier build's project-services folder holds only project and profile journals (the
/// conversations live in the main folder), and no later build reads them: each start opens its
/// projects under new runtime ids. Before the snapshot gate they grew to gigabytes. They go once
/// no host of that build runs (its `owner.lock` is free); a held file is left for a later launch.
fn prune_exited_build_journals(sibling: &Path) {
    let Ok(owner) = OpenOptions::new()
        .read(true)
        .write(true)
        .open(sibling.join("owner.lock"))
    else {
        return;
    };
    if owner.try_lock().is_err() {
        return;
    }
    let Ok(entries) = std::fs::read_dir(sibling.join("transcripts")) else {
        return;
    };
    for entry in entries.flatten() {
        let _ = std::fs::remove_file(entry.path());
    }
}
const COMPANION_ROOT: &str = "project-services-v1";
fn private_bin_dir(dir: &Path, kind: &str) -> Result<PathBuf> {
    let bin = dir.join(kind).join(Uuid::new_v4().to_string());
    std::fs::create_dir_all(&bin).map_err(err)?;
    Ok(bin)
}
fn stage_engine_in(bin: &Path, engine: &Path) -> Result<PathBuf> {
    let staged = bin.join(ENGINE_FILE_NAME);
    std::fs::copy(engine, &staged).map_err(err)?;
    Ok(staged)
}
/// The engine a running host adopts, staged like [`stage_session_host`] stages a new host's.
/// It lives outside `hosts/`: nothing beside it shows whether its host is still running.
/// Adoption only happens to a host started from a build output without an engine.
fn stage_engine(dir: &Path, engine: &Path) -> Result<PathBuf> {
    if !cfg!(windows) {
        return Ok(engine.to_path_buf());
    }
    stage_engine_in(&private_bin_dir(dir, "engines")?, engine)
}
const START_TIMEOUT: Duration = Duration::from_secs(15);
const START_POLL: Duration = Duration::from_millis(50);

/// The host holds this lock from before publication through exit. A failed ping
/// alone never authorizes a replacement. Only contention means an owner exists.
pub(crate) fn owner_present(dir: &Path) -> Result<bool> {
    let file = match OpenOptions::new()
        .read(true)
        .write(true)
        .open(dir.join("owner.lock"))
    {
        Ok(file) => file,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(err(e)),
    };
    match file.try_lock() {
        Ok(()) => Ok(false),
        Err(std::fs::TryLockError::WouldBlock) => Ok(true),
        Err(std::fs::TryLockError::Error(e)) => Err(err(e)),
    }
}

fn await_launch_lock(lock: &File, deadline: Instant) -> Result<()> {
    loop {
        match lock.try_lock() {
            Ok(()) => return Ok(()),
            Err(std::fs::TryLockError::WouldBlock) if Instant::now() < deadline => {
                thread::sleep(START_POLL)
            }
            Err(std::fs::TryLockError::WouldBlock) => {
                return Err("Timed out waiting for another session host launch".into())
            }
            Err(std::fs::TryLockError::Error(e)) => return Err(err(e)),
        }
    }
}

impl Client {
    pub fn connect(engine: Option<&Path>) -> Result<Self> {
        let dir = data_dir()?;
        Self::connect_at(engine, &dir)
    }
    pub fn connect_at(engine: Option<&Path>, dir: &Path) -> Result<Self> {
        Self::connect_with_capabilities(engine, dir).map(|(client, _)| client)
    }
    pub(crate) fn connect_with_capabilities(
        engine: Option<&Path>,
        dir: &Path,
    ) -> Result<(Self, Value)> {
        protect_dir(dir)?;
        let deadline = Instant::now() + START_TIMEOUT;
        // OS file lock prevents two concurrently launched desktop windows from electing two hosts.
        let lock = OpenOptions::new()
            .create(true)
            .truncate(false)
            .read(true)
            .write(true)
            .open(dir.join("host.lock"))
            .map_err(err)?;
        await_launch_lock(&lock, deadline)?;
        while owner_present(dir)? {
            if let Ok((client, capabilities)) = Self::load(dir) {
                client.hand_over_engine(engine, dir, &capabilities)?;
                return Ok((client, capabilities));
            }
            if Instant::now() >= deadline {
                return Err("The session host still owns this workspace but did not respond. Its sessions were left intact.".into());
            }
            thread::sleep(START_POLL);
        }
        let log = OpenOptions::new()
            .create(true)
            .append(true)
            .open(dir.join("host.log"))
            .map_err(err)?;
        let (host_exe, engine) = stage_session_host(dir, engine)?;
        let mut command = Command::new(host_exe);
        if let Some(engine) = engine {
            command
                .env("WRONGSTACK_DESKTOP_ENGINE", engine)
                .env_remove("WRONGSTACK_DESKTOP_BUN")
                .env_remove("WRONGSTACK_DESKTOP_ENTRY");
        }
        command
            .arg("--session-host")
            .env("WRONGSTACK_DESKTOP_DATA", dir)
            .stdin(Stdio::null())
            .stdout(Stdio::from(log.try_clone().map_err(err)?))
            .stderr(Stdio::from(log));
        hide(&mut command);
        // The host outlives the window: keep it out of the launching terminal's process group
        // so closing that terminal (or Ctrl+C) does not take every session down with it.
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            command.process_group(0);
        }
        let mut child = command.spawn().map_err(err)?;
        let deadline = Instant::now() + START_TIMEOUT;
        loop {
            // Do not probe owner.lock during the child's own try_lock. Wait for
            // publication by this child, not an earlier host's stale address.
            if let Ok(endpoint) = Self::read_endpoint(dir) {
                if endpoint.pid == child.id() {
                    if let Ok(connected) = Self::verify(endpoint) {
                        return Ok(connected);
                    }
                }
            }
            if let Some(status) = child.try_wait().map_err(err)? {
                return Err(format!(
                    "Session host exited ({status}); inspect {}",
                    dir.join("host.log").display()
                ));
            }
            if Instant::now() > deadline {
                return Err("Session host startup timed out".into());
            }
            thread::sleep(START_POLL);
        }
    }
    /// A running host that was started without an engine takes this launch's engine. Hosts
    /// that predate the `engine` field report nothing and are left as they are.
    fn hand_over_engine(
        &self,
        engine: Option<&Path>,
        dir: &Path,
        capabilities: &Value,
    ) -> Result<()> {
        let Some(engine) = engine else {
            return Ok(());
        };
        if capabilities["engine"] == false {
            let staged = stage_engine(dir, engine)?;
            self.call("engine.adopt", json!({"path": staged.to_string_lossy()}))?;
        }
        Ok(())
    }
    pub(crate) fn load(dir: &Path) -> Result<(Self, Value)> {
        if !owner_present(dir)? {
            return Err("Session host has exited".into());
        }
        Self::verify(Self::read_endpoint(dir)?)
    }
    fn read_endpoint(dir: &Path) -> Result<Endpoint> {
        serde_json::from_reader(File::open(dir.join("host.json")).map_err(err)?).map_err(err)
    }
    fn verify(endpoint: Endpoint) -> Result<(Self, Value)> {
        let c = Self::for_endpoint(endpoint);
        let pong = c.call("ping", json!({}))?;
        if pong["protocol"] != 1 || pong["pid"] != c.endpoint.pid {
            return Err("Session host protocol mismatch".into());
        }
        Ok((c, pong))
    }
    pub fn call(&self, method: &str, params: Value) -> Result<Value> {
        let request = serde_json::to_vec(
            &json!({"token":self.endpoint.token,"method":method,"params":params}),
        )
        .map_err(err)?;
        if request.len() as u64 + 1 > REQUEST_FRAME_BYTES {
            return Err(
                "This request exceeds the native attachment limit. Your draft is kept.".into(),
            );
        }
        // Existing human hosts stay alive during updates. Refuse oversized sends
        // before touching a legacy 1 MiB connection, rather than dropping the draft.
        if request.len() > 1024 * 1024 && method != "ping" {
            let caps = self.call("ping", json!({}))?;
            if request.len() as u64 + 1 > caps["requestFrameBytes"].as_u64().unwrap_or(1024 * 1024)
            {
                return Err("This session is attached to an older host with a 1 MB limit. Keep the draft and open a new session on the current desktop build to send these files.".into());
            }
        }
        // Discovery is retried within the launch budget. A single silent port
        // must not consume the full timeout for a normal request.
        let probe = method == "ping";
        let mut request = request;
        request.push(b'\n');
        let text = self.pool.request(&self.endpoint, &request, probe)?;
        let reply: Value = serde_json::from_str(&text).map_err(err)?;
        if let Some(error) = reply["error"].as_str() {
            return Err(error.into());
        }
        Ok(reply["result"].clone())
    }
}
pub fn serve() -> Result<()> {
    let dir = data_dir()?;
    protect_dir(&dir)?;
    let ownership = OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(dir.join("owner.lock"))
        .map_err(err)?;
    ownership
        .try_lock()
        .map_err(|_| "Session host already running".to_string())?;
    let state = HostState::new(&dir)?;
    crate::project_runtime::start_idle_sweep(&state);
    let server = TcpListener::bind("127.0.0.1:0").map_err(err)?;
    let endpoint = Endpoint {
        port: server.local_addr().map_err(err)?.port(),
        token: format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple()),
        pid: std::process::id(),
    };
    let pending = dir.join("host.pending.json");
    serde_json::to_writer(File::create(&pending).map_err(err)?, &endpoint).map_err(err)?;
    // Windows rename does not replace existing paths.
    if dir.join("host.json").exists() {
        std::fs::remove_file(dir.join("host.json")).map_err(err)?;
    }
    std::fs::rename(pending, dir.join("host.json")).map_err(err)?;
    // Bound both running requests and the queue; renderer polling reuses OS threads.
    let token = endpoint.token.clone();
    let pool = crate::request_pool::RequestPool::new(move |stream| {
        let _ = handle(stream, &token, &state);
    });
    for stream in server.incoming() {
        let stream = stream.map_err(err)?;
        pool.submit(stream);
    }
    Ok(())
}
/// Idle keep-alive connections close after this long without another request. Clients
/// poll well inside it while open, and a pooled socket that was closed is discarded or
/// retried by `transport`.
const CONNECTION_IDLE_TIMEOUT: Duration = Duration::from_secs(60);
fn handle(mut stream: TcpStream, token: &str, state: &Arc<HostState>) -> Result<()> {
    let _ = stream.set_nodelay(true);
    stream
        .set_read_timeout(Some(CONNECTION_IDLE_TIMEOUT))
        .map_err(err)?;
    stream
        .set_write_timeout(Some(Duration::from_secs(3)))
        .map_err(err)?;
    let mut reader = BufReader::new(stream.try_clone().map_err(err)?);
    loop {
        let text = match read_frame_next(&mut reader, REQUEST_FRAME_BYTES)? {
            Some(text) => text,
            None => return Ok(()),
        };
        let request: Value = serde_json::from_str(&text).map_err(err)?;
        if request["token"].as_str() != Some(token) {
            return Err("Unauthorized".into());
        }
        let response = match state.request(
            request["method"].as_str().ok_or("Missing method")?,
            &request["params"],
        ) {
            Ok(result) => json!({"result":result}),
            Err(error) => json!({"error":error}),
        };
        stream.write_all(&response_frame(&response)?).map_err(err)?;
    }
}
/// One reply as a complete newline-terminated frame, so it reaches the socket in a single
/// write. `serde_json::to_writer` on a bare `TcpStream` issues a system call per JSON token:
/// a 256 KiB journal page took ~150 ms to send that way (about 0.6 MB/s), which made a long
/// conversation take minutes, and a long-lived project's journal hours, to reopen.
fn response_frame(response: &Value) -> Result<Vec<u8>> {
    let mut frame = serde_json::to_vec(response).map_err(err)?;
    frame.push(b'\n');
    Ok(frame)
}
