use super::*;

impl HostState {
    /// The stop file the engine started under `runtime_id` was told to watch.
    pub(super) fn own_stop_file(&self, runtime_id: &str) -> PathBuf {
        self.dir
            .join("transcripts")
            .join(format!("{runtime_id}.stop"))
    }
    /// The file the engine serving conversation `id` watches for a graceful stop request
    /// (`WRONGSTACK_DESKTOP_STOP_FILE`): its own, or the one of the spare it took over.
    pub(super) fn stop_file(&self, id: &str) -> PathBuf {
        let runtime = self
            .aliases
            .lock()
            .ok()
            .and_then(|aliases| aliases.get(id).cloned());
        self.own_stop_file(runtime.as_deref().unwrap_or(id))
    }
    /// Stops a session. An engine is asked first, through its stop file, so it runs its
    /// graceful shutdown: every conversation journal it holds gets its `session_end` (a killed
    /// one read as a crash on the next launch) and an unused boot session is closed as a
    /// strictly empty journal the empty-session sweep can remove. One still running after
    /// [`ENGINE_STOP_GRACE`] is stopped hard; terminals are stopped hard at once.
    pub(crate) fn stop(self: &Arc<Self>, id: &str) -> Result<Value> {
        let mut live = self.live.lock().map_err(err)?;
        let session = live.get_mut(id);
        {
            let mut changes = self.session_changes.lock().map_err(err)?;
            match changes.get_mut(id) {
                // Reconnect may replace a live spare if its claim fails.
                Some(SessionChange::Reconnecting { stop_when_started }) => {
                    *stop_when_started = true;
                }
                Some(SessionChange::Opening { stop_when_started }) if session.is_none() => {
                    *stop_when_started = true;
                }
                _ if session.is_none() => return Err("Session is not running".into()),
                _ => {}
            }
        }
        let Some(session) = session else {
            return Ok(Value::Null);
        };
        if session.stop_requested {
            return Ok(Value::Null);
        }
        let Some(pid) = session.agent_pid.filter(|_| session.master.is_none()) else {
            drop(live);
            return self.kill(id, None);
        };
        // Mark the shutdown before asking for it: whichever way the engine leaves, its exit
        // and disconnect are a stop the host requested, not an engine failure to report.
        if let Some(engine) = session.engine.as_ref() {
            engine.request_stop();
        }
        // Keep exit and reconnect from replacing this engine during the stop request.
        let grace = if std::fs::write(self.stop_file(id), b"").is_ok() {
            ENGINE_STOP_GRACE
        } else {
            Self::kill_live_session(session)?;
            ENGINE_STOP_RETRY
        };
        // The shutdown takes seconds: the conversation shows as stopping (no longer live, not
        // yet offered for reconnect) until its engine exits.
        session.stop_requested = true;
        let _ = self.publish_runtime_state(id, "stopping", None, None);
        drop(live);
        let host = Arc::clone(self);
        let id = id.to_owned();
        thread::spawn(move || {
            host.enforce_engine_stop(
                &id,
                pid,
                grace,
                |id, pid| host.kill(id, Some(pid)),
                thread::sleep,
            );
        });
        Ok(Value::Null)
    }
    pub(super) fn enforce_engine_stop(
        &self,
        id: &str,
        pid: u32,
        grace: Duration,
        mut force_stop: impl FnMut(&str, u32) -> Result<Value>,
        mut sleep: impl FnMut(Duration),
    ) {
        let deadline = std::time::Instant::now() + grace;
        // Only this engine: a reconnect may start another one on the same id meanwhile.
        let running = || {
            self.live
                .lock()
                .map(|live| {
                    live.get(id)
                        .is_some_and(|s| s.stop_requested && s.agent_pid == Some(pid))
                })
                .unwrap_or(false)
        };
        while running() {
            if std::time::Instant::now() >= deadline {
                let _ = force_stop(id, pid);
                sleep(ENGINE_STOP_RETRY);
            } else {
                sleep(Duration::from_millis(100));
            }
        }
    }
    pub(super) fn read(&self, id: &str, offset: Option<u64>) -> Result<Value> {
        if !self.registry.lock().map_err(err)?.contains_session(id)? {
            return Err("Unknown session".into());
        }
        let path = self.dir.join("transcripts").join(format!("{id}.bin"));
        let mut file = match File::open(path) {
            Ok(f) => f,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                return Ok(json!({"offset":0,"bytes":[],"end":0}))
            }
            Err(e) => return Err(err(e)),
        };
        let end = file.metadata().map_err(err)?.len();
        let offset = offset
            .unwrap_or_else(|| end.saturating_sub(262144))
            .min(end);
        let remaining = end - offset;
        if remaining == 0 {
            return Ok(json!({"offset":offset,"bytes":[],"end":end}));
        }
        file.seek(SeekFrom::Start(offset)).map_err(err)?;
        let mut bytes = vec![0; remaining.min(65536) as usize];
        let n = file.read(&mut bytes).map_err(err)?;
        bytes.truncate(n);
        Ok(json!({"offset":offset+n as u64,"bytes":bytes,"end":end}))
    }
    /// Forgets a session: a running one is stopped first, then its row, drafts and desktop
    /// transcript go. The WrongStack conversation an agent recorded stays in the project history.
    pub(super) fn remove(self: &Arc<Self>, id: &str) -> Result<Value> {
        let _change = self.begin_session_change(id, SessionChange::Removing)?;
        if let Err(error) = self.stop(id) {
            // A normal exit may beat the stop. The removal reservation holds off any reconnect.
            if self.live.lock().map_err(err)?.contains_key(id) {
                return Err(error);
            }
        }
        // Wait for the exit watcher to release the process before deleting the session.
        let deadline = std::time::Instant::now() + ENGINE_STOP_GRACE + Duration::from_secs(10);
        while self.live.lock().map_err(err)?.contains_key(id) {
            if std::time::Instant::now() > deadline {
                return Err("The session did not stop; try again".into());
            }
            thread::sleep(Duration::from_millis(50));
        }
        if !self.registry.lock().map_err(err)?.remove(id)? {
            return Err("Unknown session".into());
        }
        for extension in [
            "bin",
            "jsonl",
            "events.jsonl",
            "events.jsonl.seed.json",
            "listen.json",
            "system-prompt-variant",
        ] {
            // Best effort: a file still held open is left behind rather than failing the removal.
            let _ = std::fs::remove_file(
                self.dir
                    .join("transcripts")
                    .join(format!("{id}.{extension}")),
            );
        }
        Ok(Value::Null)
    }
    #[cfg(windows)]
    pub(super) fn kill(&self, id: &str, expected_pid: Option<u32>) -> Result<Value> {
        self.kill_windows_with(id, expected_pid, |pid| {
            let target = crate::windows_process::StopTarget::capture(pid)?;
            Ok(move || target.stop())
        })
    }

    #[cfg(windows)]
    pub(super) fn kill_windows_with<F: FnOnce() -> Result<()>>(
        &self,
        id: &str,
        expected_pid: Option<u32>,
        capture: impl FnOnce(u32) -> Result<F>,
    ) -> Result<Value> {
        let live = self.live.lock().map_err(err)?;
        let session = live.get(id).ok_or("Session is not running")?;
        if expected_pid.is_some() && session.agent_pid != expected_pid {
            return Ok(Value::Null);
        }
        if let Some(pid) = session.agent_pid {
            // Retain process handles before releasing the table. Waiting for Windows
            // to stop this tree must leave the other sessions' PTYs accessible.
            let stop = capture(pid)?;
            drop(live);
            stop()?;
        }
        Ok(Value::Null)
    }

    #[cfg(not(windows))]
    pub(super) fn kill(&self, id: &str, expected_pid: Option<u32>) -> Result<Value> {
        let mut live = self.live.lock().map_err(err)?;
        let session = live.get_mut(id).ok_or("Session is not running")?;
        // A delayed stop belongs to the engine that was running when it was requested.
        if expected_pid.is_some() && session.agent_pid != expected_pid {
            return Ok(Value::Null);
        }
        Self::kill_live_session(session)
    }
    fn kill_live_session(session: &mut LiveSession) -> Result<Value> {
        if !cfg!(windows) {
            if let Some(killer) = session.killer.as_mut() {
                killer.kill().map_err(err)?;
            }
        }
        if let Some(pid) = session.agent_pid {
            #[cfg(windows)]
            {
                crate::windows_process::stop_tree(pid)?;
            }
            #[cfg(not(windows))]
            {
                // The engine leads its own process group: signal the whole group.
                Command::new("kill")
                    .args(["-TERM", "--", &format!("-{pid}")])
                    .status()
                    .map_err(err)?;
            }
        }
        Ok(Value::Null)
    }
}
