mod engine_process;
mod session_io;
mod spares;
mod stop;

use crate::engine::{engine_status_frame, Engine};
use crate::transcript::{CursorHandshake, Transcript};
use crate::{
    err, now,
    registry::{Registry, Session},
    Result,
};
use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde_json::{json, Value};
#[cfg(test)]
use std::net::TcpListener;
use std::{
    collections::HashMap,
    fs::File,
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{Arc, Mutex},
    thread,
    time::Duration,
};
use uuid::Uuid;
type SharedWriter = Arc<Mutex<Box<dyn Write + Send>>>;
/// When a spare was claimed (none while it waits); a claimed start has the usual deadline.
type ClaimTime = Arc<Mutex<Option<std::time::Instant>>>;

pub struct LiveSession {
    pub master: Option<Box<dyn MasterPty + Send>>,
    pub writer: Option<SharedWriter>,
    pub killer: Option<Box<dyn ChildKiller + Send + Sync>>,
    pub agent_pid: Option<u32>,
    pub engine: Option<Arc<Engine>>,
    pub(crate) stop_requested: bool,
}
pub struct HostState {
    pub(crate) project_runtimes: Mutex<HashMap<String, crate::project_runtime::ProjectRuntime>>,
    pub registry: Mutex<Registry>,
    pub live: Mutex<HashMap<String, LiveSession>>,
    session_changes: Mutex<HashMap<String, SessionChange>>,
    pub dir: PathBuf,
    pub(crate) desktop_probe: Mutex<()>,
    /// The engine a later launch handed over when this host was started without one.
    adopted_engine: Mutex<Option<PathBuf>>,
    /// Booted engines waiting to become a conversation, newest last.
    spares: Mutex<Vec<SpareEngine>>,
    /// Conversations whose running engine was started under another runtime id (a spare taken
    /// over by a reconnect): conversation id -> the engine's runtime id, whose stop file the
    /// engine watches.
    aliases: Mutex<HashMap<String, String>>,
    /// Working directories a spare is being started for right now, so a second request does
    /// not start another while the first one's process is still being created.
    warming: Mutex<std::collections::HashSet<String>>,
}

enum SessionChange {
    Opening { stop_when_started: bool },
    Reconnecting { stop_when_started: bool },
    Removing,
}

struct SessionChangeGuard<'a> {
    changes: &'a Mutex<HashMap<String, SessionChange>>,
    id: &'a str,
}

impl Drop for SessionChangeGuard<'_> {
    fn drop(&mut self) {
        if let Ok(mut changes) = self.changes.lock() {
            changes.remove(self.id);
        }
    }
}

/// An engine started ahead of need for one working directory. An engine boot takes seconds
/// (every service, plugin and index client starts), and a conversation used to wait for all of
/// it each time one was opened or resumed. A spare has booted already: claiming it only tells
/// it which conversation it is, and the host connects once it answers.
pub(crate) struct SpareEngine {
    runtime_id: String,
    workdir: String,
    /// The engine command it was started from; a spare from another engine is not used.
    engine: String,
    claimed: Arc<Mutex<Option<std::time::Instant>>>,
    /// The conversation its exit watcher reports to: its own runtime id, or the conversation
    /// that took it over ([`HostState::adopt_spare`]).
    owner: Arc<Mutex<String>>,
    /// When it was started: an old spare carries stale boot-time state and is about to stop.
    started: std::time::Instant,
}

/// Spare engines kept at most, across all working directories. An idle engine holds about a
/// gigabyte, so only the most recently used working directory keeps one.
const SPARE_LIMIT: usize = 1;
/// How long an unclaimed spare waits before it stops itself (the engine enforces it, so a
/// spare left behind by a crashed host still ends). Its boot-time config, plugins and project
/// instructions are this old at most.
const SPARE_MAX_AGE: Duration = Duration::from_secs(20 * 60);
/// A spare this close to its own stop is not handed out: it could exit before it answers.
const SPARE_CLAIM_MARGIN: Duration = Duration::from_secs(60);
/// A refill waits this long after a conversation opens, so the new engine boot does not
/// compete with the conversation the user is looking at.
const SPARE_REFILL_DELAY: Duration = Duration::from_secs(30);
/// How long a spare asked to stop may take for its graceful shutdown before it is stopped hard.
const SPARE_STOP_GRACE: Duration = Duration::from_secs(30);
/// How long an engine asked to stop may take for its graceful shutdown before it is stopped
/// hard. Measured graceful stops of a resumed conversation took 4–6 s.
const ENGINE_STOP_GRACE: Duration = Duration::from_secs(12);
/// Avoid repeatedly invoking the OS stop command while the exit watcher is catching up.
const ENGINE_STOP_RETRY: Duration = Duration::from_secs(1);

/// Identity variants the engine accepts. Same set as `SYSTEM_PROMPT_VARIANTS` in core.
const PROMPT_VARIANTS: &[&str] = &["lite", "default", "pro", "scout", "quick"];

fn normalize_prompt_variant(value: &str) -> Option<String> {
    let value = value.trim();
    PROMPT_VARIANTS.contains(&value).then(|| value.to_owned())
}

/// The claim a spare engine waits for: a new conversation, or a recorded one to resume.
/// `variant` is that conversation's system prompt. The spare already booted on the profile
/// default, and it applies this before it tells the host it is ready.
fn spare_claim(history: Option<(&str, bool)>, variant: Option<&str>) -> Value {
    let mut claim = match history {
        Some((source, fork)) => json!({"resume": source, "fork": fork}),
        None => json!({}),
    };
    if let Some(variant) = variant {
        claim["systemPromptVariant"] = json!(variant);
    }
    claim
}

/// How an engine's exit is reported. A stop the host requested is a normal stop even when the
/// process was stopped hard and its exit code is non-zero; only an unrequested exit is a
/// failure worth a red warning.
fn engine_exit_state(
    success: bool,
    expected_stop: bool,
    restore_error: Option<&str>,
) -> (&'static str, Option<String>) {
    if success || expected_stop {
        ("stopped", None)
    } else {
        (
            "error",
            Some(
                restore_error
                    .unwrap_or("WrongStack engine exited; inspect engine logs")
                    .to_owned(),
            ),
        )
    }
}

/// A startup failure a person can act on. The raw OS text (WSAEADDRINUSE, "os error 10048")
/// stays in the engine transcript; the pending session gets the meaning instead of a socket
/// phrase it cannot act on.
pub(crate) fn engine_start_error(error: &str) -> String {
    const PORT_BUSY: [&str; 3] = [
        "os error 10048",
        "address already in use",
        "Address already in use",
    ];
    if PORT_BUSY.iter().any(|needle| error.contains(needle)) {
        return "The engine could not open its local port because another process is using it. WrongStack retries automatically; restart the desktop if this keeps happening.".into();
    }
    error.to_owned()
}

/// The port an engine reported after binding. `None` while the file is absent or incomplete,
/// when it is malformed, or for port 0 (never a usable address). The host waits on this answer
/// instead of reserving a socket itself.
fn engine_listen_port(path: &Path) -> Option<u16> {
    let value: Value = serde_json::from_slice(&std::fs::read(path).ok()?).ok()?;
    u16::try_from(value["port"].as_u64()?)
        .ok()
        .filter(|port| *port > 0)
}

/// A command's program and arguments, to tell engines started from different builds apart.
fn command_identity(command: &Command) -> String {
    let mut identity = command.get_program().to_string_lossy().into_owned();
    for arg in command.get_args() {
        identity.push('\0');
        identity.push_str(&arg.to_string_lossy());
    }
    identity
}
impl HostState {
    pub fn new(dir: &Path) -> Result<Arc<Self>> {
        let registry = Registry::open(dir)?;
        registry.recover()?;
        std::fs::create_dir_all(dir.join("transcripts")).map_err(err)?;
        Ok(Arc::new(Self {
            project_runtimes: Mutex::new(HashMap::new()),
            registry: Mutex::new(registry),
            live: Mutex::new(HashMap::new()),
            session_changes: Mutex::new(HashMap::new()),
            dir: dir.into(),
            desktop_probe: Mutex::new(()),
            adopted_engine: Mutex::new(None),
            spares: Mutex::new(Vec::new()),
            aliases: Mutex::new(HashMap::new()),
            warming: Mutex::new(std::collections::HashSet::new()),
        }))
    }
    pub fn request(self: &Arc<Self>, method: &str, p: &Value) -> Result<Value> {
        match method {
            "ping" => Ok(
                json!({"protocol":1,"pid":std::process::id(),"projectApi":1,"transport":crate::host::TRANSPORT_VERSION,"engineBuild":crate::host::engine_build(),"requestFrameBytes":crate::host::REQUEST_FRAME_BYTES,"engine":self.engine_command().is_ok()}),
            ),
            "engine.adopt" => self.adopt_engine(field(p, "path")?),
            "snapshot" => {
                let r = self.registry.lock().map_err(err)?;
                Ok(
                    json!({"projects":r.projects()?,"sessions":r.sessions()?,"hostPid":std::process::id(),"layout":r.setting(p["layoutKey"].as_str().unwrap_or("layout"))?,"appearance":r.setting("appearance")?}),
                )
            }
            "project.register" => Ok(json!(self
                .registry
                .lock()
                .map_err(err)?
                .register(field(p, "root")?)?)),
            "project.open" => self.open_project_runtime(
                field(p, "projectId")?,
                p["retry"].as_bool().unwrap_or(false),
            ),
            "project.status" => self.project_runtime_status(field(p, "projectId")?),
            "project.events" => {
                if p["tail"] == true {
                    return self.project_journal_end(field(p, "projectId")?);
                }
                self.project_events(
                    field(p, "projectId")?,
                    p["offset"].as_u64().unwrap_or(0),
                    p["recent"].as_u64(),
                    p["runtimeId"].as_str(),
                )
            }
            "project.send" => self.project_send(field(p, "projectId")?, p["message"].clone()),
            "project.http" => self.project_http(field(p, "projectId")?, p),
            "profile.open" => self.open_profile_runtime(p["retry"].as_bool().unwrap_or(false)),
            "profile.status" => self.runtime_status("@profile"),
            "profile.events" => self.project_events(
                "@profile",
                p["offset"].as_u64().unwrap_or(0),
                p["recent"].as_u64(),
                p["runtimeId"].as_str(),
            ),
            "profile.send" => self.project_send("@profile", p["message"].clone()),
            "profile.http" => self.project_http("@profile", p),
            "session.open" => {
                if p.get("history").is_some() {
                    return Err("Recorded conversations require session.restore".into());
                }
                self.open(p)
            }
            "session.restore" => {
                history_source(p)?.ok_or("Missing history source")?;
                let mut params = p.clone();
                params["kind"] = json!("agent");
                self.open(&params)
            }
            "session.reconnect" => self.reconnect(p),
            "session.prewarm" => self.prewarm(field(p, "id")?),
            "session.read" => self.read(field(p, "id")?, p["offset"].as_u64()),
            "session.write" => {
                let data = field(p, "data")?.to_owned();
                let live = self.live.lock().map_err(err)?;
                let writer = live
                    .get(field(p, "id")?)
                    .and_then(|s| s.writer.as_ref())
                    .map(Arc::clone)
                    .ok_or("Terminal is not running")?;
                drop(live);
                let mut writer = writer.lock().map_err(err)?;
                writer.write_all(data.as_bytes()).map_err(err)?;
                writer.flush().map_err(err)?;
                Ok(Value::Null)
            }
            "session.resize" => {
                let live = self.live.lock().map_err(err)?;
                let master = live
                    .get(field(p, "id")?)
                    .and_then(|s| s.master.as_ref())
                    .ok_or("Terminal is not running")?;
                let rows = dimension(p, "rows")?;
                let cols = dimension(p, "cols")?;
                master
                    .resize(PtySize {
                        rows,
                        cols,
                        pixel_width: 0,
                        pixel_height: 0,
                    })
                    .map_err(err)?;
                Ok(Value::Null)
            }
            "session.kill" => self.stop(field(p, "id")?),
            "session.remove" => self.remove(field(p, "id")?),
            "engine.send" => {
                let id = field(p, "id")?;
                let sent =
                    self.send_engine_command(id, p["message"].clone(), "Engine is still starting")?;
                // A conversation without a name takes its first prompt's. Naming is a
                // convenience: a failure here never fails the prompt that was sent.
                if let Some(prompt) = sent_prompt(&p["message"]) {
                    if let Ok(registry) = self.registry.lock() {
                        let _ = registry.name_untitled(id, prompt);
                    }
                }
                Ok(sent)
            }
            "session.rename" => {
                self.registry
                    .lock()
                    .map_err(err)?
                    .rename(field(p, "id")?, field(p, "title")?)?;
                Ok(Value::Null)
            }
            "session.prompt-variant" => self.set_prompt_variant(p),
            "engine.events" => {
                let id = field(p, "id")?;
                if !self.registry.lock().map_err(err)?.contains_session(id)? {
                    return Err("Unknown session".into());
                }
                Engine::events(
                    &self
                        .dir
                        .join("transcripts")
                        .join(format!("{id}.events.jsonl")),
                    p["offset"].as_u64().unwrap_or(0),
                )
            }
            "engine.http" => {
                self.request_engine_http(field(p, "id")?, p, "Engine is still starting")
            }
            "engine.browser_frame" => {
                let live = self.live.lock().map_err(err)?;
                Ok(live
                    .get(field(p, "id")?)
                    .and_then(|s| s.engine.as_ref())
                    .ok_or("Engine is still starting")?
                    .live_frame(p["after"].as_u64().unwrap_or(0)))
            }
            "engine.identity" => {
                let live = self.live.lock().map_err(err)?;
                Ok(live
                    .get(field(p, "id")?)
                    .and_then(|s| s.engine.as_ref())
                    .ok_or("Engine is still starting")?
                    .identity())
            }
            "settings.save" => {
                self.registry
                    .lock()
                    .map_err(err)?
                    .set_setting(field(p, "key")?, field(p, "value")?)?;
                Ok(Value::Null)
            }
            _ => Err(format!("Unknown method: {method}")),
        }
    }
    pub(crate) fn send_engine_command(
        &self,
        id: &str,
        message: Value,
        not_ready: &str,
    ) -> Result<Value> {
        // Queue admission and the stop flag are serialized by the same live lock.
        let live = self.live.lock().map_err(err)?;
        let session = live.get(id).ok_or(not_ready)?;
        if session.stop_requested {
            return Err("Engine is stopping".into());
        }
        session.engine.as_ref().ok_or(not_ready)?.send(message)
    }
    pub(crate) fn request_engine_http(
        &self,
        id: &str,
        params: &Value,
        not_ready: &str,
    ) -> Result<Value> {
        let (engine, method) = {
            let live = self.live.lock().map_err(err)?;
            let session = live.get(id).ok_or(not_ready)?;
            let engine = session.engine.as_ref().ok_or(not_ready)?;
            let method = field(params, "method")?;
            if session.stop_requested && matches!(method, "POST" | "PUT" | "PATCH" | "DELETE") {
                return Err("Engine is stopping".into());
            }
            (Arc::clone(engine), method)
        };
        // Network I/O can outlast shutdown and must not hold the live lock.
        engine.http(
            method,
            field(params, "resource")?,
            &params["body"],
            params["operationId"].as_str(),
        )
    }
    fn open(self: &Arc<Self>, p: &Value) -> Result<Value> {
        self.open_with_terminal(p, |session| self.open_terminal(session))
    }
    fn open_with_terminal(
        self: &Arc<Self>,
        p: &Value,
        start_terminal: impl FnOnce(&Session) -> Result<()>,
    ) -> Result<Value> {
        let history = history_source(p)?;
        let kind = field(p, "kind")?;
        if history.is_some() && (kind != "agent" || p.get("workdir").is_some()) {
            return Err("History opens an agent at its registered project root".into());
        }
        if kind != "terminal" && kind != "agent" {
            return Err("Session kind must be agent or terminal".into());
        }
        let prompt_variant = match p.get("systemPromptVariant") {
            None | Some(Value::Null) => None,
            Some(Value::String(value)) => {
                Some(normalize_prompt_variant(value).ok_or("Unknown system prompt")?)
            }
            Some(_) => return Err("Unknown system prompt".into()),
        };
        if kind == "terminal" && prompt_variant.is_some() {
            return Err("A terminal has no system prompt".into());
        }
        let project_id = field(p, "projectId")?;
        let workdir = self
            .registry
            .lock()
            .map_err(err)?
            .workdir(project_id, p["workdir"].as_str())?;
        // An agent conversation opened without a name is named after its first prompt; until
        // then the interface shows a localized placeholder (the stored one is for readers
        // that do not know `untitled`).
        let named = p["title"].as_str().map(str::trim).filter(|t| !t.is_empty());
        let untitled = named.is_none() && kind == "agent";
        let title = named.unwrap_or(if kind == "agent" {
            "New conversation"
        } else {
            "Terminal"
        });
        if title.len() > 200 || title.chars().any(char::is_control) {
            return Err("Title must contain 1–200 bytes without control characters".into());
        }
        let workdir_text = workdir.to_string_lossy().into_owned();
        let spare = if kind == "agent" {
            self.take_spare(&workdir_text)
        } else {
            None
        };
        let s = Session {
            // A claimed spare's runtime id becomes the conversation's: its process, journal,
            // transcript and readiness files are already keyed by it.
            id: spare.as_ref().map_or_else(
                || Uuid::new_v4().to_string(),
                |spare| spare.runtime_id.clone(),
            ),
            project_id: project_id.into(),
            title: title.into(),
            kind: kind.into(),
            workdir: workdir.to_string_lossy().into(),
            status: "starting".into(),
            created_at: now(),
            updated_at: now(),
            exit_code: None,
            error: None,
            untitled,
        };
        let _change = match self.begin_session_change(
            &s.id,
            SessionChange::Opening {
                stop_when_started: false,
            },
        ) {
            Ok(guard) => guard,
            Err(error) => {
                if let Some(spare) = &spare {
                    self.stop_spare(spare.runtime_id.clone());
                }
                return Err(error);
            }
        };
        if let Err(error) = self.registry.lock().map_err(err)?.insert(&s) {
            if let Some(spare) = &spare {
                self.stop_spare(spare.runtime_id.clone());
            }
            return Err(error);
        }
        // Named before the engine boots, including a spare that is already running on the
        // profile default. Reconnect reads the same file back onto the next process.
        if let Some(variant) = prompt_variant.as_deref() {
            if let Err(error) = self.write_prompt_variant(&s.id, variant) {
                if let Some(spare) = &spare {
                    self.stop_spare(spare.runtime_id.clone());
                }
                let _ =
                    self.registry
                        .lock()
                        .map_err(err)?
                        .state(&s.id, "error", None, Some(&error));
                return Err(error);
            }
        }
        let result = if kind == "terminal" {
            start_terminal(&s)
        } else if let Some(spare) = &spare {
            // The record exists before the claim: the engine may answer at once, and its
            // "running" state must find the conversation to update.
            self.claim_spare(spare, history).inspect_err(|_| {
                self.stop_spare(spare.runtime_id.clone());
            })
        } else {
            self.start_engine_with_history(&s.id, &s.workdir, true, history)
        };
        if let Err(e) = result {
            let message = engine_start_error(&e);
            self.registry
                .lock()
                .map_err(err)?
                .state(&s.id, "error", None, Some(&message))?;
            self.record_engine_failure(&s.id, &message);
            return Err(message);
        }
        if !self.apply_deferred_stop(&s.id)? && kind == "agent" {
            self.refill_spare(s.workdir.clone());
        }
        Ok(json!(s))
    }
    fn begin_session_change<'a>(
        &'a self,
        id: &'a str,
        change: SessionChange,
    ) -> Result<SessionChangeGuard<'a>> {
        let mut changes = self.session_changes.lock().map_err(err)?;
        if let Some(active) = changes.get(id) {
            return Err(match active {
                SessionChange::Opening { .. } => "This session is still opening",
                SessionChange::Reconnecting { .. } => "This conversation's engine is still running",
                SessionChange::Removing => "This conversation is being removed",
            }
            .into());
        }
        changes.insert(id.into(), change);
        Ok(SessionChangeGuard {
            changes: &self.session_changes,
            id,
        })
    }
    fn apply_deferred_stop(self: &Arc<Self>, id: &str) -> Result<bool> {
        let requested = matches!(
            self.session_changes.lock().map_err(err)?.get(id),
            Some(
                SessionChange::Opening {
                    stop_when_started: true
                } | SessionChange::Reconnecting {
                    stop_when_started: true
                }
            )
        );
        if requested {
            self.stop(id)?;
        }
        Ok(requested)
    }
    /// Starts a stopped agent conversation's engine again on its own record and journal,
    /// resuming the WrongStack session it recorded: the conversation keeps its id, its tab and
    /// its history, and its journal continues where the stopped engine left it.
    fn reconnect(self: &Arc<Self>, p: &Value) -> Result<Value> {
        self.reconnect_with_engine_start(p, |session, history| {
            self.start_engine_with_history(
                &session.id,
                &session.workdir,
                true,
                Some((history, false)),
            )
        })
    }
    fn reconnect_with_engine_start(
        self: &Arc<Self>,
        p: &Value,
        start_engine: impl FnOnce(&Session, &str) -> Result<()>,
    ) -> Result<Value> {
        let id = field(p, "id")?;
        let (history, fork) = history_source(p)?.ok_or("Missing history source")?;
        if fork {
            return Err("Reconnecting resumes the conversation's own session".into());
        }
        let _change = self.begin_session_change(
            id,
            SessionChange::Reconnecting {
                stop_when_started: false,
            },
        )?;
        let is_live = self.live.lock().map_err(err)?.contains_key(id);
        let session = {
            let registry = self.registry.lock().map_err(err)?;
            let session = registry
                .sessions()?
                .into_iter()
                .find(|s| s.id == id)
                .ok_or("Unknown session")?;
            if session.kind != "agent" {
                return Err("Only agent conversations have an engine to reconnect".into());
            }
            if is_live || matches!(session.status.as_str(), "running" | "starting" | "stopping") {
                return Err("This conversation's engine is still running".into());
            }
            // Claim the start before another request can read the same stopped record.
            registry.state(id, "starting", None, None)?;
            session
        };
        // A spare already booted in this working directory resumes the conversation in about a
        // second instead of a whole engine boot; without one, or if it cannot be told, the
        // conversation boots its own engine as before.
        if let Some(spare) = self.take_spare(&session.workdir) {
            if self.adopt_spare(&spare, id, history).is_ok() {
                if !self.apply_deferred_stop(id)? {
                    self.refill_spare(session.workdir.clone());
                }
                return Ok(json!({ "id": id }));
            }
        }
        if let Err(e) = start_engine(&session, history) {
            let message = engine_start_error(&e);
            self.registry
                .lock()
                .map_err(err)?
                .state(id, "error", None, Some(&message))?;
            self.record_engine_failure(id, &message);
            return Err(message);
        }
        self.apply_deferred_stop(id)?;
        Ok(json!({ "id": id }))
    }
    /// The file that names the system prompt this conversation was opened with.
    fn prompt_variant_path(&self, id: &str) -> PathBuf {
        self.dir
            .join("transcripts")
            .join(format!("{id}.system-prompt-variant"))
    }
    fn read_prompt_variant(&self, id: &str) -> Option<String> {
        let text = std::fs::read_to_string(self.prompt_variant_path(id)).ok()?;
        normalize_prompt_variant(&text)
    }
    fn write_prompt_variant(&self, id: &str, variant: &str) -> Result<()> {
        let variant = normalize_prompt_variant(variant).ok_or("Unknown system prompt")?;
        let path = self.prompt_variant_path(id);
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(err)?;
        }
        let tmp = path.with_extension("tmp");
        std::fs::write(&tmp, variant.as_bytes()).map_err(err)?;
        std::fs::rename(&tmp, &path).map_err(err)?;
        Ok(())
    }
    /// Records a later identity change so a reconnect boots that tab's prompt, not the profile default.
    fn set_prompt_variant(&self, p: &Value) -> Result<Value> {
        let id = field(p, "id")?;
        let variant = p["systemPromptVariant"]
            .as_str()
            .and_then(|value| normalize_prompt_variant(value))
            .ok_or("Unknown system prompt")?;
        let kind = self
            .registry
            .lock()
            .map_err(err)?
            .sessions()?
            .into_iter()
            .find(|session| session.id == id)
            .ok_or("Unknown session")?
            .kind;
        if kind != "agent" {
            return Err("A terminal has no system prompt".into());
        }
        self.write_prompt_variant(id, &variant)?;
        Ok(json!({ "systemPromptVariant": variant }))
    }
}
/// The prompt text an engine message carries: a user message sent now, or one queued for later.
fn sent_prompt(message: &Value) -> Option<&str> {
    match message["type"].as_str()? {
        "user_message" => crate::registry::user_message_text(&message["payload"]),
        "queue.add" => message["payload"]["journalRaw"]
            .as_str()
            .filter(|raw| !raw.trim().is_empty())
            .or_else(|| message["payload"]["text"].as_str()),
        _ => None,
    }
}
fn history_source(p: &Value) -> Result<Option<(&str, bool)>> {
    let Some(source) = p.get("history") else {
        return Ok(None);
    };
    let id = field(source, "id")?;
    // Only project-relative journal identities. No prefix switches, traversal,
    // absolute paths or platform-specific path spellings reach the CLI.
    if id.is_empty()
        || id.len() > 512
        || id.split('/').any(|part| {
            part.is_empty()
                || part.starts_with('-')
                || !part
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || c == b'_' || c == b'-')
        })
    {
        return Err("Invalid recorded session identity".into());
    }
    let fork = match field(source, "mode")? {
        "resume" => false,
        "fork" => true,
        _ => return Err("History mode must be resume or fork".into()),
    };
    Ok(Some((id, fork)))
}

#[cfg(test)]
mod history_tests;

fn engine_command(adopted: Option<&Path>) -> Result<Command> {
    if let (Ok(bun), Ok(entry)) = (
        std::env::var("WRONGSTACK_DESKTOP_BUN"),
        std::env::var("WRONGSTACK_DESKTOP_ENTRY"),
    ) {
        if !Path::new(&bun).is_absolute() || !Path::new(&entry).is_file() {
            return Err("Invalid development engine paths; build the workspace first".into());
        }
        let mut c = Command::new(bun);
        c.arg(entry);
        return Ok(c);
    }
    let path = std::env::var_os("WRONGSTACK_DESKTOP_ENGINE")
        .map(PathBuf::from)
        .or_else(|| adopted.map(Path::to_path_buf))
        .ok_or(
            "No desktop engine was found. Reinstall WrongStack Desktop, start the application \
             from its portable folder next to the bundled wrongstack-engine, or run \
             bun run desktop:v2 for development.",
        )?;
    if !path.is_absolute() || !path.is_file() {
        return Err("Invalid desktop engine executable path".into());
    }
    Ok(Command::new(path))
}

pub fn hide(command: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000);
    }
    #[cfg(not(windows))]
    let _ = command;
}
pub fn field<'a>(p: &'a Value, key: &str) -> Result<&'a str> {
    p[key]
        .as_str()
        .ok_or_else(|| format!("Missing string: {key}"))
}
fn dimension(p: &Value, key: &str) -> Result<u16> {
    let n = p[key].as_u64().ok_or("Invalid terminal size")?;
    if !(1..=500).contains(&n) {
        return Err("Terminal size must be between 1 and 500".into());
    }
    Ok(n as u16)
}
