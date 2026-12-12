use super::*;

impl HostState {
    pub(super) fn engine_command(&self) -> Result<Command> {
        let adopted = self.adopted_engine.lock().map_err(err)?.clone();
        engine_command(adopted.as_deref())
    }
    /// A host started from a build output with no engine beside it outlives that window, so a
    /// later launch that has an engine hands it over instead of failing every workspace. An
    /// engine the host already has is never replaced.
    pub(super) fn adopt_engine(&self, path: &str) -> Result<Value> {
        if self.engine_command().is_ok() {
            return Ok(json!({"adopted":false}));
        }
        let path = PathBuf::from(path);
        if !path.is_absolute() || !path.is_file() {
            return Err("Invalid desktop engine executable path".into());
        }
        *self.adopted_engine.lock().map_err(err)? = Some(path);
        Ok(json!({"adopted":true}))
    }
    pub(crate) fn start_engine(
        self: &Arc<Self>,
        runtime_id: &str,
        workdir: &str,
        bind_session: bool,
    ) -> Result<()> {
        self.start_engine_with_history(runtime_id, workdir, bind_session, None)
    }
    pub(super) fn start_engine_with_history(
        self: &Arc<Self>,
        runtime_id: &str,
        workdir: &str,
        bind_session: bool,
        history: Option<(&str, bool)>,
    ) -> Result<()> {
        self.spawn_engine(runtime_id, workdir, bind_session, history, false)
            .map(|_| ())
    }
    /// Starts an engine. A `spare` one boots and waits for its claim
    /// ([`HostState::claim_spare`]) with no deadline; the host connects to it only after it
    /// answers. Returns when the start was claimed (now, for any other engine).
    pub(super) fn spawn_engine(
        self: &Arc<Self>,
        runtime_id: &str,
        workdir: &str,
        bind_session: bool,
        history: Option<(&str, bool)>,
        spare: bool,
    ) -> Result<(ClaimTime, Arc<Mutex<String>>)> {
        // The engine binds the port itself (`--port 0`) and reports the one it got. Reserving
        // an ephemeral port here and dropping it before the child runs left a race the engine
        // could lose with WSAEADDRINUSE (os error 10048) while its session was still pending.
        let listen_path = self.listen_file(runtime_id);
        let _ = std::fs::remove_file(&listen_path);
        let token = format!("{}{}", Uuid::new_v4().simple(), Uuid::new_v4().simple());
        let mut command = self.engine_command()?;
        let (claim_path, ready_path) = self.spare_files(runtime_id);
        let stop_path = self.own_stop_file(runtime_id);
        let _ = std::fs::remove_file(&stop_path);
        command.env("WRONGSTACK_DESKTOP_STOP_FILE", &stop_path);
        command.env("WRONGSTACK_DESKTOP_LISTEN_FILE", &listen_path);
        // Windows does not end a child with its parent: the engine watches this host and stops
        // itself once the host is gone, instead of running on with nobody to stop it.
        command.env(
            "WRONGSTACK_DESKTOP_HOST_PID",
            std::process::id().to_string(),
        );
        let claimed = Arc::new(Mutex::new((!spare).then(std::time::Instant::now)));
        if spare {
            let _ = std::fs::remove_file(&ready_path);
            let _ = std::fs::remove_file(&claim_path);
            command.env("WRONGSTACK_DESKTOP_SPARE_CLAIM", &claim_path);
            command.env(
                "WRONGSTACK_DESKTOP_SPARE_MAX_AGE_MS",
                SPARE_MAX_AGE.as_millis().to_string(),
            );
            command.env("WRONGSTACK_DESKTOP_RESTORE_READY", &ready_path);
        }
        if let Some((id, fork)) = history {
            // A reconnected conversation reuses its runtime id: an earlier restore's answer
            // must not read as this start being ready.
            let _ = std::fs::remove_file(&ready_path);
            command.args(["--resume", id]);
            command.env("WRONGSTACK_DESKTOP_RESTORE_READY", &ready_path);
            if fork {
                command.arg("--fork-session");
            }
        }
        command
            .args(["--host", "127.0.0.1", "--port", "0", "--require-token"])
            .current_dir(workdir)
            .env("WEBUI_TOKEN", &token)
            // Let the engine's own bind retry advance past a port another process grabbed
            // between its probe and its listen; it reports the port it finally bound.
            .env("WEBUI_STRICT_PORT", "0")
            .env("WRONGSTACK_DESKTOP", "1")
            // This conversation's prompt, when one was chosen. Absent for a spare,
            // which learns it from the claim, and for a session opened before the picker.
            .envs(
                self.read_prompt_variant(runtime_id)
                    .map(|variant| ("WRONGSTACK_DESKTOP_SYSTEM_PROMPT_VARIANT", variant)),
            )
            // The registry already resolved project and profile service roots.
            .env(
                "WRONGSTACK_DESKTOP_USE_CWD_AS_PROJECT_ROOT",
                if bind_session { "0" } else { "1" },
            )
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        let disabled_frontend = self.dir.join("frontend-disabled");
        std::fs::create_dir_all(&disabled_frontend).map_err(err)?;
        command.env("WRONGSTACK_DESKTOP_EMPTY_DIST", disabled_frontend);
        hide(&mut command);
        // Its own process group, so stopping the session reaches the tools the engine started
        // (Windows uses `taskkill /T` for the same tree).
        #[cfg(unix)]
        {
            use std::os::unix::process::CommandExt;
            command.process_group(0);
        }
        // A refill can wake long after the last Desktop exited. Check at launch, not
        // when scheduling it, and do not apply the shutdown grace to optional work.
        if spare && !self.may_warm_spare() {
            return Err("No desktop attached for spare engine".into());
        }
        let sink = Transcript::open(&self.dir.join("transcripts"), runtime_id)?;
        let mut child = command.spawn().map_err(err)?;
        let pid = child.id();
        let _ = self.log_reader(
            runtime_id.to_owned(),
            Some(pid),
            Box::new(child.stdout.take().ok_or("Missing engine stdout")?),
            Arc::clone(&sink),
            None,
        );
        // Separate streams avoid corrupting concurrent JSONL/byte writes to one transcript.
        let _ = self.log_reader(
            runtime_id.to_owned(),
            Some(pid),
            Box::new(child.stderr.take().ok_or("Missing engine stderr")?),
            sink,
            None,
        );
        self.live.lock().map_err(err)?.insert(
            runtime_id.to_owned(),
            LiveSession {
                master: None,
                writer: None,
                killer: None,
                agent_pid: Some(pid),
                engine: None,
                stop_requested: false,
            },
        );
        let host = Arc::clone(self);
        let id = runtime_id.to_owned();
        // A spare answers through the readiness file too, once it is claimed.
        let restoring = history.is_some() || spare;
        let watched = Arc::clone(&claimed);
        let owner = Arc::new(Mutex::new(runtime_id.to_owned()));
        let owned = Arc::clone(&owner);
        thread::spawn(move || {
            // The conversation this engine serves; a reconnect that takes over a spare changes
            // it (under the live lock) before the claim, so read it for every report.
            let owner = || {
                owned
                    .lock()
                    .map(|o| o.clone())
                    .unwrap_or_else(|_| id.clone())
            };
            // The 90 s start deadline runs from the claim: a spare waits unclaimed for as long
            // as it is not needed.
            let expired = || {
                watched
                    .lock()
                    .ok()
                    .and_then(|at| *at)
                    .is_some_and(|at| at.elapsed() > Duration::from_secs(90))
            };
            let mut ready = false;
            let mut startup_failure: Option<String> = None;
            loop {
                if let Some(message) = startup_failure.as_deref() {
                    if host.finish_failed_engine_start(&id, &owned, message, child.try_wait()) {
                        break;
                    }
                    let _ = child.kill();
                    thread::sleep(Duration::from_millis(250));
                    continue;
                }
                let exited = child.try_wait().transpose();
                // Decided under the live lock: a reconnect takes a spare over (and claims it)
                // under the same lock, so an exit is either an unclaimed spare's or the
                // conversation's, never lost between the two.
                let unclaimed_exit = matches!(exited, Some(Ok(_))) && {
                    let mut live = host.live.lock().unwrap();
                    let unclaimed = watched.lock().map(|at| at.is_none()).unwrap_or(false);
                    if unclaimed {
                        host.clear_engine_stop_request(&id, &id);
                        live.remove(&id);
                    }
                    unclaimed
                };
                match exited {
                    Some(Ok(_)) if unclaimed_exit => {
                        // An unclaimed spare stopped (replaced, or the engine exited): it was
                        // never a conversation, so it leaves nothing behind.
                        if let Ok(mut spares) = host.spares.lock() {
                            spares.retain(|spare| spare.runtime_id != id);
                        }
                        let (claim, ready_file) = host.spare_files(&id);
                        let transcripts = host.dir.join("transcripts");
                        for path in [
                            claim,
                            ready_file,
                            transcripts.join(format!("{id}.listen.json")),
                            transcripts.join(format!("{id}.bin")),
                            transcripts.join(format!("{id}.jsonl")),
                        ] {
                            let _ = std::fs::remove_file(path);
                        }
                        break;
                    }
                    Some(result) => {
                        if host.finish_engine_exit(
                            &id,
                            &owned,
                            result,
                            restoring.then_some(ready_path.as_path()),
                        ) {
                            break;
                        }
                        thread::sleep(Duration::from_millis(250));
                        continue;
                    }
                    None => {}
                }
                if !ready {
                    if restoring {
                        let restored = std::fs::read(&ready_path)
                            .ok()
                            .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok());
                        if let Some(message) =
                            restored.as_ref().and_then(|value| value["error"].as_str())
                        {
                            startup_failure = Some(message.to_owned());
                            continue;
                        }
                        if restored
                            .as_ref()
                            .and_then(|value| value["sessionId"].as_str())
                            .is_none()
                        {
                            if expired() {
                                startup_failure =
                                    Some("Recorded conversation startup timed out".into());
                                continue;
                            }
                            // A claimed spare answers within moments; check it often.
                            let quick =
                                spare && watched.lock().map(|at| at.is_some()).unwrap_or(false);
                            thread::sleep(Duration::from_millis(if quick { 25 } else { 250 }));
                            continue;
                        }
                    }
                    // The engine writes the port it actually bound once it listens. Reading it
                    // is the only way to address a socket the host did not choose.
                    if let Some(port) = engine_listen_port(&listen_path) {
                        if let Ok(engine) = Engine::connect(
                            port,
                            &token,
                            &host
                                .dir
                                .join("transcripts")
                                .join(format!("{}.events.jsonl", owner())),
                            bind_session,
                        ) {
                            let mut live = host.live.lock().unwrap();
                            let conversation = owner();
                            if let Some(session) = live.get_mut(&conversation) {
                                host.attach_ready_engine(&conversation, session, engine);
                            }
                            ready = true;
                        } else if expired() {
                            startup_failure =
                                Some("WrongStack engine startup timed out after 90 seconds".into());
                            continue;
                        }
                    } else if expired() {
                        startup_failure =
                            Some("WrongStack engine startup timed out after 90 seconds".into());
                        continue;
                    }
                }
                // A claimed spare is polled quickly: its readiness answer is the whole wait.
                let claimed_spare = spare && watched.lock().map(|at| at.is_some()).unwrap_or(false);
                thread::sleep(Duration::from_millis(if !ready && claimed_spare {
                    25
                } else {
                    250
                }));
            }
            let conversation = owner();
            if conversation != id {
                // These files are private to the retired spare.
                let (claim, ready_file) = host.spare_files(&id);
                let transcripts = host.dir.join("transcripts");
                for path in [
                    claim,
                    ready_file,
                    transcripts.join(format!("{id}.listen.json")),
                    transcripts.join(format!("{id}.bin")),
                    transcripts.join(format!("{id}.jsonl")),
                ] {
                    let _ = std::fs::remove_file(path);
                }
            }
        });
        Ok((claimed, owner))
    }
    pub(super) fn finish_failed_engine_start(
        &self,
        runtime_id: &str,
        owner: &Mutex<String>,
        message: &str,
        exit: std::io::Result<Option<std::process::ExitStatus>>,
    ) -> bool {
        let Ok(Some(code)) = exit else {
            return false;
        };
        let expected_stop = self.release_engine(runtime_id, owner);
        let conversation = owner
            .lock()
            .map(|id| id.clone())
            .unwrap_or_else(|_| runtime_id.to_owned());
        if expected_stop {
            let _ = self.publish_runtime_state(&conversation, "stopped", code.code(), None);
            return true;
        }
        let message = engine_start_error(message);
        self.record_engine_failure(&conversation, &message);
        let _ = self.publish_runtime_state(&conversation, "error", None, Some(&message));
        true
    }
    pub(super) fn finish_engine_exit(
        &self,
        runtime_id: &str,
        owner: &Mutex<String>,
        result: std::io::Result<std::process::ExitStatus>,
        restore_result: Option<&Path>,
    ) -> bool {
        let Ok(code) = result else {
            // The process may still be running. Keep its ownership and pending stop request.
            return false;
        };
        let expected_stop = self.release_engine(runtime_id, owner);
        let restore_error = restore_result
            .and_then(|path| std::fs::read(path).ok())
            .and_then(|bytes| serde_json::from_slice::<Value>(&bytes).ok())
            .and_then(|value| value["error"].as_str().map(str::to_owned));
        let conversation = owner
            .lock()
            .map(|id| id.clone())
            .unwrap_or_else(|_| runtime_id.to_owned());
        let (status, error) =
            engine_exit_state(code.success(), expected_stop, restore_error.as_deref());
        let error = error.map(|message| engine_start_error(&message));
        if let Some(message) = error.as_deref() {
            self.record_engine_failure(&conversation, message);
        }
        let _ = self.publish_runtime_state(&conversation, status, code.code(), error.as_deref());
        true
    }
    pub(super) fn attach_ready_engine(
        &self,
        id: &str,
        session: &mut LiveSession,
        engine: Arc<Engine>,
    ) {
        // A stop asked for while the engine was still starting could not mark it then: mark it
        // now, so the disconnect its exit causes is reported as expected, not as a failure.
        if session.stop_requested {
            engine.request_stop();
            return;
        }
        // The journal gets one typed lifecycle frame, so a pending tab and a later replay both
        // know the engine reached the ready state instead of inferring it from a disconnect.
        let _ = engine.record_notice(engine_status_frame("ready", None));
        session.engine = Some(engine);
        let _ = self.publish_runtime_state(id, "running", None, None);
    }
    /// Gives a failed start a durable, readable journal entry beside the registry row. The
    /// engine process has exited by the time this is called, so no other writer holds the file.
    pub(super) fn record_engine_failure(&self, id: &str, message: &str) {
        let journal = self
            .dir
            .join("transcripts")
            .join(format!("{id}.events.jsonl"));
        crate::engine::record_engine_failure(&journal, message);
    }
    /// Releases an engine and reports whether the host had asked it to stop, so its exit is
    /// reported as a normal stop rather than a failure.
    pub(super) fn release_engine(&self, runtime_id: &str, owner: &Mutex<String>) -> bool {
        let mut live = self.live.lock().unwrap();
        let conversation = owner
            .lock()
            .map(|id| id.clone())
            .unwrap_or_else(|_| runtime_id.to_owned());
        let expected_stop = live
            .get(&conversation)
            .is_some_and(|session| session.stop_requested);
        // A cold reconnect can reuse this path as soon as the conversation is released.
        self.clear_engine_stop_request(runtime_id, &conversation);
        live.remove(&conversation);
        expected_stop
    }
    fn clear_engine_stop_request(&self, runtime_id: &str, conversation: &str) {
        let _ = std::fs::remove_file(self.own_stop_file(runtime_id));
        if let Ok(mut aliases) = self.aliases.lock() {
            if aliases.get(conversation).is_some_and(|id| id == runtime_id) {
                aliases.remove(conversation);
            }
        }
    }
}
