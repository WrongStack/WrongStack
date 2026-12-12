use super::*;

impl HostState {
    /// The paths a spare engine is told its conversation by, and answers through.
    pub(super) fn spare_files(&self, runtime_id: &str) -> (PathBuf, PathBuf) {
        let transcripts = self.dir.join("transcripts");
        (
            transcripts.join(format!("{runtime_id}.claim.json")),
            transcripts.join(format!("{runtime_id}.restore.json")),
        )
    }
    /// Where an engine records the port it actually bound. The host owns port selection no
    /// more: it asks for `--port 0` and reads the answer here, so the two never race for the
    /// same socket on Windows.
    pub(super) fn listen_file(&self, runtime_id: &str) -> PathBuf {
        self.dir
            .join("transcripts")
            .join(format!("{runtime_id}.listen.json"))
    }
    /// A running spare for `workdir` from the current engine, removed from the pool. Spares
    /// from another engine build are stopped instead.
    pub(super) fn take_spare(self: &Arc<Self>, workdir: &str) -> Option<SpareEngine> {
        let current = self.engine_command().ok().map(|c| command_identity(&c))?;
        let mut spares = self.spares.lock().ok()?;
        let stale: Vec<String> = spares
            .iter()
            .filter(|spare| spare.engine != current)
            .map(|spare| spare.runtime_id.clone())
            .collect();
        spares.retain(|spare| spare.engine == current);
        let live = self.live.lock().ok()?;
        // A spare about to stop by itself is left alone: it leaves the pool when it exits.
        let index = spares.iter().position(|spare| {
            spare.workdir == workdir
                && live.contains_key(&spare.runtime_id)
                && spare.started.elapsed() < SPARE_MAX_AGE.saturating_sub(SPARE_CLAIM_MARGIN)
        });
        drop(live);
        let taken = index.map(|index| spares.remove(index));
        drop(spares);
        for id in stale {
            self.stop_spare(id);
        }
        taken
    }
    /// Asks a spare the host no longer wants to stop through its claim file, so it shuts down
    /// gracefully and closes its boot session (a hard kill would leave a 0-byte transcript).
    /// One that is still running after [`SPARE_STOP_GRACE`] is stopped hard.
    pub(super) fn stop_spare(self: &Arc<Self>, runtime_id: String) {
        let _ = self.stop_spare_with(
            runtime_id,
            |host, id, pid| host.kill(id, pid),
            thread::sleep,
        );
    }
    pub(super) fn stop_spare_with(
        self: &Arc<Self>,
        runtime_id: String,
        mut force_stop: impl FnMut(&HostState, &str, Option<u32>) -> Result<Value> + Send + 'static,
        sleep: impl FnMut(Duration) + Send + 'static,
    ) -> Option<thread::JoinHandle<()>> {
        let mut live = self.live.lock().ok()?;
        let session = live.get_mut(&runtime_id)?;
        let pid = session.agent_pid;
        let (claim, _) = self.spare_files(&runtime_id);
        let next = claim.with_extension("json.tmp");
        let asked = std::fs::write(&next, br#"{"stop":true}"#)
            .and_then(|()| std::fs::rename(&next, &claim))
            .is_ok();
        // After a rollback, a prior stop watchdog is still keyed by the conversation ID.
        session.stop_requested = true;
        drop(live);
        let pid = pid?;
        let grace = if asked {
            SPARE_STOP_GRACE
        } else {
            Duration::ZERO
        };
        let host = Arc::clone(self);
        Some(thread::spawn(move || {
            host.enforce_engine_stop(
                &runtime_id,
                pid,
                grace,
                |id, pid| force_stop(&host, id, Some(pid)),
                sleep,
            );
        }))
    }
    /// Tells a spare which conversation it is; from now on its start has the usual deadline.
    pub(super) fn claim_spare(
        &self,
        spare: &SpareEngine,
        history: Option<(&str, bool)>,
    ) -> Result<()> {
        let (claim, _) = self.spare_files(&spare.runtime_id);
        let next = claim.with_extension("json.tmp");
        std::fs::write(
            &next,
            serde_json::to_vec(&spare_claim(
                history,
                self.read_prompt_variant(&spare.runtime_id).as_deref(),
            ))
            .map_err(err)?,
        )
        .map_err(err)?;
        *spare.claimed.lock().map_err(err)? = Some(std::time::Instant::now());
        if let Err(error) = std::fs::rename(&next, &claim) {
            if let Ok(mut guard) = spare.claimed.lock() {
                *guard = None;
            }
            let _ = std::fs::remove_file(&next);
            return Err(err(error));
        }
        Ok(())
    }
    /// Makes a running spare the engine of the stopped conversation `id` and tells it to resume
    /// `history`. The conversation keeps its id, record and journal: the spare's process entry,
    /// exit reports and journal move to `id`, and a stop for `id` reaches the stop file the
    /// spare watches. If the claim cannot be written, everything goes back, the spare is asked
    /// to stop, and the error is returned so the caller boots an engine of its own.
    pub(super) fn adopt_spare(
        self: &Arc<Self>,
        spare: &SpareEngine,
        id: &str,
        history: &str,
    ) -> Result<()> {
        self.adopt_spare_with_claim(spare, id, history, |next, claim| {
            std::fs::rename(next, claim).map_err(err)
        })
    }
    pub(super) fn adopt_spare_with_claim(
        self: &Arc<Self>,
        spare: &SpareEngine,
        id: &str,
        history: &str,
        publish_claim: impl FnOnce(&Path, &Path) -> Result<()>,
    ) -> Result<()> {
        {
            let mut live = self.live.lock().map_err(err)?;
            let entry = live
                .remove(&spare.runtime_id)
                .ok_or("The spare engine has stopped")?;
            live.insert(id.to_owned(), entry);
            *spare.owner.lock().map_err(err)? = id.to_owned();
            // Claimed under the live lock: from now on its exit is the conversation's.
            *spare.claimed.lock().map_err(err)? = Some(std::time::Instant::now());
            self.aliases
                .lock()
                .map_err(err)?
                .insert(id.to_owned(), spare.runtime_id.clone());
        }
        let (claim, _) = self.spare_files(&spare.runtime_id);
        let next = claim.with_extension("json.tmp");
        let written = serde_json::to_vec(&spare_claim(
            Some((history, false)),
            self.read_prompt_variant(id).as_deref(),
        ))
        .map_err(err)
        .and_then(|bytes| std::fs::write(&next, bytes).map_err(err))
        .and_then(|()| publish_claim(&next, &claim));
        if let Err(error) = written {
            if let Ok(mut live) = self.live.lock() {
                if let Some(entry) = live.remove(id) {
                    live.insert(spare.runtime_id.clone(), entry);
                }
                if let Ok(mut owner) = spare.owner.lock() {
                    *owner = spare.runtime_id.clone();
                }
                if let Ok(mut claimed) = spare.claimed.lock() {
                    *claimed = None;
                }
            }
            if let Ok(mut aliases) = self.aliases.lock() {
                aliases.remove(id);
            }
            self.stop_spare(spare.runtime_id.clone());
            return Err(error);
        }
        Ok(())
    }
    /// Starts a spare for `workdir` in the background, after [`SPARE_REFILL_DELAY`], unless one
    /// is waiting there, stopping the oldest spares beyond [`SPARE_LIMIT`].
    pub(super) fn refill_spare(self: &Arc<Self>, workdir: String) {
        self.warm_spare(workdir, SPARE_REFILL_DELAY);
    }
    /// A stopped conversation is on screen: start the spare its reconnect would take now, so
    /// the reconnect resumes in about a second. Nothing happens for a running conversation, a
    /// terminal, or a working directory that has a spare already or is getting one.
    pub(super) fn prewarm(self: &Arc<Self>, id: &str) -> Result<Value> {
        let session = self
            .registry
            .lock()
            .map_err(err)?
            .sessions()?
            .into_iter()
            .find(|s| s.id == id)
            .ok_or("Unknown session")?;
        let stopped = matches!(session.status.as_str(), "stopped" | "error" | "interrupted");
        if session.kind != "agent" || !stopped || self.live.lock().map_err(err)?.contains_key(id) {
            return Ok(json!({ "warming": false }));
        }
        self.warm_spare(session.workdir, Duration::ZERO);
        Ok(json!({ "warming": true }))
    }
    /// Starts a spare for `workdir` in the background after `delay`, unless one is waiting
    /// there or being started, stopping the oldest spares beyond [`SPARE_LIMIT`].
    fn warm_spare(self: &Arc<Self>, workdir: String, delay: Duration) {
        let host = Arc::clone(self);
        thread::spawn(move || {
            if !delay.is_zero() {
                thread::sleep(delay);
            }
            let Ok(engine) = host.engine_command().map(|c| command_identity(&c)) else {
                return;
            };
            let first = host
                .warming
                .lock()
                .map(|mut warming| warming.insert(workdir.clone()))
                .unwrap_or(false);
            if !first {
                return;
            }
            host.start_spare(&workdir, engine);
            if let Ok(mut warming) = host.warming.lock() {
                warming.remove(&workdir);
            }
        });
    }
    /// The body of [`HostState::warm_spare`], run while `workdir` is marked as warming.
    fn start_spare(self: &Arc<Self>, workdir: &str, engine: String) {
        let host = self;
        let workdir = workdir.to_owned();
        {
            let Ok(spares) = host.spares.lock() else {
                return;
            };
            if spares
                .iter()
                .any(|spare| spare.workdir == workdir && spare.engine == engine)
            {
                return;
            }
        }
        let runtime_id = Uuid::new_v4().to_string();
        let Ok((claimed, owner)) = host.spawn_engine(&runtime_id, &workdir, true, None, true)
        else {
            return;
        };
        let overflow: Vec<String> = {
            let Ok(mut spares) = host.spares.lock() else {
                return;
            };
            spares.push(SpareEngine {
                runtime_id,
                workdir,
                engine,
                claimed,
                owner,
                started: std::time::Instant::now(),
            });
            let excess = spares.len().saturating_sub(SPARE_LIMIT);
            spares
                .drain(..excess)
                .map(|spare| spare.runtime_id)
                .collect()
        };
        for id in overflow {
            host.stop_spare(id);
        }
    }
}
