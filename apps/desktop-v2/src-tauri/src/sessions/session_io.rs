use super::*;

impl HostState {
    pub(super) fn log_reader(
        self: &Arc<Self>,
        id: String,
        pid: Option<u32>,
        mut reader: Box<dyn Read + Send>,
        sink: Arc<Mutex<Transcript>>,
        startup: Option<SharedWriter>,
    ) -> thread::JoinHandle<()> {
        let host = Arc::clone(self);
        thread::spawn(move || {
            let report_error = |error: std::io::Error| {
                let detail = format!("Transcript IO: {error}");
                let _ = writeln!(std::io::stderr().lock(), "{id}: {detail}");
                let (Some(pid), Ok(live)) = (pid, host.live.lock()) else {
                    return;
                };
                // A retired reader cannot put its diagnostic on a replacement process.
                if live
                    .get(&id)
                    .is_some_and(|session| session.agent_pid == Some(pid))
                {
                    if let Ok(registry) = host.registry.lock() {
                        let _ = registry.note_transcript_error(&id, &detail);
                    }
                }
            };
            let mut buffer = [0; 32768];
            let mut handshake = CursorHandshake::default();
            let mut sink = Some(sink);
            let result = (|| -> std::io::Result<()> {
                loop {
                    let count = reader.read(&mut buffer)?;
                    if count == 0 {
                        break;
                    }
                    let (bytes, reply) = if startup.is_some() {
                        handshake.feed(&buffer[..count])
                    } else {
                        (buffer[..count].to_vec(), false)
                    };
                    if reply {
                        if let Some(writer) = &startup {
                            let mut writer = writer
                                .lock()
                                .map_err(|e| std::io::Error::other(e.to_string()))?;
                            writer.write_all(b"\x1b[1;1R")?;
                            writer.flush()?;
                        }
                    }
                    if let Some(transcript) = sink.as_ref().filter(|_| !bytes.is_empty()) {
                        let append = transcript
                            .lock()
                            .map_err(|e| std::io::Error::other(e.to_string()))
                            .and_then(|mut transcript| transcript.append(&bytes));
                        if let Err(error) = append {
                            // Stop recording this stream. Keep draining the process pipe.
                            sink = None;
                            report_error(error);
                        }
                    }
                }
                Ok(())
            })();
            if let Err(error) = result {
                report_error(error);
            }
        })
    }
    pub(super) fn open_terminal(self: &Arc<Self>, s: &Session) -> Result<()> {
        let pair = native_pty_system()
            .openpty(PtySize {
                rows: 30,
                cols: 110,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(err)?;
        #[cfg(windows)]
        let shell = std::env::var("SystemRoot")
            .map(|p| PathBuf::from(p).join("System32/WindowsPowerShell/v1.0/powershell.exe"))
            .map_err(err)?;
        #[cfg(not(windows))]
        let shell = PathBuf::from(std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".into()));
        let mut cmd = CommandBuilder::new(shell);
        cmd.cwd(crate::shell_dir::shell_dir(&s.workdir));
        cmd.env("TERM", "xterm-256color");
        #[cfg(windows)]
        cmd.arg("-NoLogo");
        let mut child = pair.slave.spawn_command(cmd).map_err(err)?;
        drop(pair.slave);
        let killer = child.clone_killer();
        let reader = pair.master.try_clone_reader().map_err(err)?;
        let process_id = child.process_id();
        let writer = Arc::new(Mutex::new(pair.master.take_writer().map_err(err)?));
        let sink = Transcript::open(&self.dir.join("transcripts"), &s.id)?;
        let _ = self.log_reader(
            s.id.clone(),
            process_id,
            reader,
            sink,
            if cfg!(windows) {
                Some(Arc::clone(&writer))
            } else {
                None
            },
        );
        self.live.lock().map_err(err)?.insert(
            s.id.clone(),
            LiveSession {
                master: Some(pair.master),
                writer: Some(writer),
                killer: Some(killer),
                agent_pid: process_id,
                engine: None,
                stop_requested: false,
            },
        );
        self.registry
            .lock()
            .map_err(err)?
            .state(&s.id, "running", None, None)?;
        let host = Arc::clone(self);
        let id = s.id.clone();
        thread::spawn(move || {
            let status = child.wait();
            host.live.lock().unwrap().remove(&id);
            if let Ok(r) = host.registry.lock() {
                match status {
                    Ok(code) => {
                        let _ = r.state(&id, "stopped", Some(code.exit_code() as i32), None);
                    }
                    Err(e) => {
                        let _ = r.state(&id, "error", None, Some(&e.to_string()));
                    }
                }
            }
        });
        Ok(())
    }
}
