use super::*;

#[test]
fn terminal_read_is_independent_of_another_sessions_metadata() {
    let dir = std::env::temp_dir().join(format!("desktop-terminal-read-{}", Uuid::new_v4()));
    let host = HostState::new(&dir).unwrap();
    {
        let registry = host.registry.lock().unwrap();
        let project = registry.register(dir.to_str().unwrap()).unwrap();
        for id in ["target", "unrelated"] {
            registry
                .insert(&Session {
                    id: id.into(),
                    project_id: project.id.clone(),
                    title: id.into(),
                    kind: "terminal".into(),
                    workdir: dir.to_string_lossy().into_owned(),
                    status: "stopped".into(),
                    created_at: now(),
                    updated_at: now(),
                    exit_code: None,
                    error: None,
                    untitled: false,
                })
                .unwrap();
        }
    }
    std::fs::write(dir.join("transcripts/target.bin"), [0, 27, 255]).unwrap();
    let before = host.request("session.read", &json!({"id":"target","offset":1}));
    {
        let db = rusqlite::Connection::open(dir.join("workspace.sqlite")).unwrap();
        db.execute(
            "UPDATE sessions SET created_at=x'00' WHERE id='unrelated'",
            [],
        )
        .unwrap();
    }
    let after = host.request("session.read", &json!({"id":"target","offset":1}));
    let idle = host.request("session.read", &json!({"id":"target","offset":10}));
    let unknown = host.request("session.read", &json!({"id":"missing"}));
    drop(host);
    let _ = std::fs::remove_dir_all(dir);

    let expected = json!({"offset":3,"bytes":[27,255],"end":3});
    assert_eq!(before, Ok(expected.clone()));
    assert_eq!(after, Ok(expected));
    assert_eq!(idle, Ok(json!({"offset":3,"bytes":[],"end":3})));
    assert_eq!(unknown, Err("Unknown session".into()));
}

#[test]
fn an_engine_exit_the_host_requested_is_a_normal_stop() {
    assert_eq!(engine_exit_state(true, false, None), ("stopped", None));
    assert_eq!(
        engine_exit_state(false, true, Some("fixture restore failed")),
        ("stopped", None),
        "a hard stop the host asked for must not surface as an engine failure"
    );
    let (status, error) = engine_exit_state(false, false, None);
    assert_eq!(status, "error");
    assert_eq!(
        error.as_deref(),
        Some("WrongStack engine exited; inspect engine logs")
    );
    assert_eq!(
        engine_exit_state(false, false, Some("startup restore failed")),
        ("error", Some("startup restore failed".into()))
    );
}

#[test]
fn a_port_another_process_holds_reads_as_actionable_text() {
    let message = engine_start_error(
        "Only one usage of each socket address (protocol/network address/port) is normally permitted. (os error 10048)",
    );
    assert!(message.contains("another process"));
    assert!(!message.contains("10048"));
    assert_eq!(engine_start_error("fixture failed"), "fixture failed");
}

#[test]
fn the_host_waits_for_the_port_the_engine_reported() {
    let dir = std::env::temp_dir().join(format!("desktop-listen-port-{}", Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("s.listen.json");
    assert_eq!(engine_listen_port(&path), None, "absent file is not ready");
    std::fs::write(&path, "{\"port\":").unwrap();
    assert_eq!(
        engine_listen_port(&path),
        None,
        "a partial write is not ready"
    );
    std::fs::write(&path, "{\"port\":0}").unwrap();
    assert_eq!(engine_listen_port(&path), None, "0 is not a usable address");
    std::fs::write(&path, "{\"port\":52341}").unwrap();
    assert_eq!(engine_listen_port(&path), Some(52341));
    let _ = std::fs::remove_dir_all(dir);
}

#[cfg(windows)]
#[test]
fn stopping_a_terminal_during_initial_open_reaches_its_shell() {
    use std::sync::mpsc;

    let dir = std::env::temp_dir().join(format!("desktop-stop-opening-{}", Uuid::new_v4()));
    let host = HostState::new(&dir).unwrap();
    let project = host
        .registry
        .lock()
        .unwrap()
        .register(dir.to_str().unwrap())
        .unwrap();
    let params = json!({"projectId":project.id,"kind":"terminal"});
    let (row_visible, published) = mpsc::channel();
    let (begin_startup, allowed) = mpsc::channel();
    let worker_host = Arc::clone(&host);
    let worker_params = params.clone();
    let open = thread::spawn(move || {
        worker_host.open_with_terminal(&worker_params, |session| {
            row_visible.send(session.id.clone()).unwrap();
            allowed.recv_timeout(Duration::from_secs(5)).unwrap();
            worker_host.open_terminal(session)
        })
    });
    let id = published.recv_timeout(Duration::from_secs(5)).unwrap();
    assert!(!host.live.lock().unwrap().contains_key(&id));
    let stop = || host.request("session.kill", &json!({"id":id}));
    let first_stop = stop();
    let repeated_stop = stop();
    begin_startup.send(()).unwrap();
    open.join().unwrap().unwrap();
    let deadline = std::time::Instant::now() + Duration::from_secs(5);
    let stopped = loop {
        let status = host.registry.lock().unwrap().sessions().unwrap()[0]
            .status
            .clone();
        if status == "stopped" {
            break true;
        }
        if first_stop.is_err() || std::time::Instant::now() >= deadline {
            break false;
        }
        thread::sleep(Duration::from_millis(10));
    };
    let still_live = host.live.lock().unwrap().contains_key(&id);
    host.request("session.remove", &json!({"id":id})).unwrap();
    let unknown_stop = stop();

    let mut failed_id = None;
    let failed_open = host.open_with_terminal(&params, |session| {
        failed_id = Some(session.id.clone());
        assert_eq!(
            host.request("session.kill", &json!({"id":session.id})),
            Ok(Value::Null)
        );
        Err("Fixture terminal startup failed".into())
    });
    let failed_id = failed_id.unwrap();
    let live_after_failure = host.live.lock().unwrap().contains_key(&failed_id);
    let stop_after_failure = host.request("session.kill", &json!({"id":failed_id}));
    host.request("session.remove", &json!({"id":failed_id}))
        .unwrap();
    drop(host);
    let _ = std::fs::remove_dir_all(dir);

    println!("EXPECTED: early stop is accepted and the shell exits");
    println!("ACTUAL: stop {first_stop:?}, terminal stopped {stopped}, live shell {still_live}");
    assert_eq!(first_stop, Ok(Value::Null));
    assert_eq!(repeated_stop, Ok(Value::Null));
    assert!(stopped);
    assert!(!still_live);
    assert_eq!(unknown_stop, Err("Session is not running".into()));
    assert_eq!(failed_open, Err("Fixture terminal startup failed".into()));
    assert!(!live_after_failure);
    assert_eq!(stop_after_failure, Err("Session is not running".into()));
}

#[cfg(windows)]
#[test]
fn removing_a_terminal_cannot_race_its_initial_open() {
    use std::sync::mpsc;
    let dir = std::env::temp_dir().join(format!("desktop-opening-terminal-{}", Uuid::new_v4()));
    let host = HostState::new(&dir).unwrap();
    let project = host
        .registry
        .lock()
        .unwrap()
        .register(dir.to_str().unwrap())
        .unwrap();
    let (registered, opened_row) = mpsc::channel();
    let (resume, released) = mpsc::channel();
    let worker_host = Arc::clone(&host);
    let params = json!({"projectId":project.id,"kind":"terminal"});
    let open_params = params.clone();
    let open = thread::spawn(move || {
        worker_host.open_with_terminal(&open_params, |session| {
            registered.send(session.id.clone()).unwrap();
            released.recv_timeout(Duration::from_secs(5)).unwrap();
            worker_host.open_terminal(session)
        })
    });
    let id = opened_row.recv_timeout(Duration::from_secs(5)).unwrap();
    // This is the exact interval a second window can see a starting row without a process.
    let during_open = host.request("session.remove", &json!({"id":id}));
    resume.send(()).unwrap();
    open.join().unwrap().unwrap();
    let tracked = host.live.lock().unwrap().contains_key(&id);
    let status = host
        .registry
        .lock()
        .unwrap()
        .sessions()
        .unwrap()
        .into_iter()
        .find(|session| session.id == id)
        .map(|session| session.status);
    println!("EXPECTED: opening is reserved and the terminal keeps its row");
    println!("ACTUAL: remove during open {during_open:?}, live shell {tracked}, row {status:?}");
    let after_open = host.request("session.remove", &json!({"id":id}));
    assert!(
        !host.live.lock().unwrap().contains_key(&id),
        "cleanup must stop the test shell"
    );

    let mut failed_id = None;
    let failed_open = host.open_with_terminal(&params, |session| {
        failed_id = Some(session.id.clone());
        Err("Fixture terminal startup failed".into())
    });
    let after_failure = host.request("session.remove", &json!({"id":failed_id.unwrap()}));
    drop(host);
    let _ = std::fs::remove_dir_all(dir);

    assert_eq!(during_open, Err("This session is still opening".into()));
    assert!(tracked);
    assert_eq!(status.as_deref(), Some("running"));
    assert_eq!(after_open, Ok(Value::Null));
    assert_eq!(failed_open, Err("Fixture terminal startup failed".into()));
    assert_eq!(after_failure, Ok(Value::Null));
}

#[test]
fn transcript_write_failure_does_not_close_the_output_pipe() {
    use std::sync::mpsc;

    struct ObservedPipe {
        reader: std::io::PipeReader,
        reads: mpsc::Sender<()>,
    }
    impl Read for ObservedPipe {
        fn read(&mut self, buffer: &mut [u8]) -> std::io::Result<usize> {
            let _ = self.reads.send(());
            self.reader.read(buffer)
        }
    }

    let dir = std::env::temp_dir().join(format!("desktop-transcript-pipe-{}", Uuid::new_v4()));
    let host = HostState::new(&dir).unwrap();
    let raw = dir.join("transcripts").join("read-only.bin");
    let journal = dir.join("transcripts").join("read-only.jsonl");
    std::fs::write(&raw, b"").unwrap();
    let sink = Transcript::from_files(File::open(raw).unwrap(), File::create(journal).unwrap());
    let (reader, mut writer) = std::io::pipe().unwrap();
    let (mut reply_reader, reply_writer) = std::io::pipe().unwrap();
    let startup: SharedWriter = Arc::new(Mutex::new(Box::new(reply_writer)));
    let (reads, received) = mpsc::channel();
    let worker = host.log_reader(
        "failed".into(),
        None,
        Box::new(ObservedPipe { reader, reads }),
        sink,
        Some(startup),
    );
    received.recv_timeout(Duration::from_secs(4)).unwrap();
    writer.write_all(b"unwritable chunk").unwrap();
    // The next read cannot be announced until the first chunk's append has returned.
    let next_read = received.recv_timeout(Duration::from_secs(4));
    let second_write = writer.write_all(b"\x1b[6nlater output");
    drop(writer);
    worker.join().unwrap();
    let mut reply = Vec::new();
    reply_reader.read_to_end(&mut reply).unwrap();

    let healthy = Transcript::open(&dir.join("transcripts"), "healthy").unwrap();
    host.log_reader(
        "healthy".into(),
        None,
        Box::new(std::io::Cursor::new(b"control output")),
        healthy,
        None,
    )
    .join()
    .unwrap();
    let recorded = std::fs::read(dir.join("transcripts").join("healthy.bin")).unwrap();
    drop(host);
    std::fs::remove_dir_all(dir).unwrap();
    assert_eq!(recorded, b"control output");
    assert!(next_read.is_ok() && second_write.is_ok(), "output must keep flowing after an append failure: read {next_read:?}, write {second_write:?}");
    assert_eq!(reply, b"\x1b[1;1R", "the terminal handshake remains active");
}

#[test]
fn transcript_failure_preserves_the_session_exit_state() {
    use std::sync::mpsc;
    struct GatedReader(mpsc::Receiver<()>);
    impl Read for GatedReader {
        fn read(&mut self, _: &mut [u8]) -> std::io::Result<usize> {
            self.0.recv_timeout(Duration::from_secs(4)).unwrap();
            Err(std::io::Error::other("fixture transcript failure"))
        }
    }
    let dir = std::env::temp_dir().join(format!("desktop-transcript-state-{}", Uuid::new_v4()));
    let host = HostState::new(&dir).unwrap();
    let id = "conversation";
    {
        let registry = host.registry.lock().unwrap();
        let project = registry.register(dir.to_str().unwrap()).unwrap();
        registry
            .insert(&Session {
                id: id.into(),
                project_id: project.id,
                title: "Transcript fixture".into(),
                kind: "agent".into(),
                workdir: dir.to_string_lossy().into(),
                status: "running".into(),
                created_at: now(),
                updated_at: now(),
                exit_code: None,
                error: None,
                untitled: false,
            })
            .unwrap();
    }
    let track = |pid| {
        host.live.lock().unwrap().insert(
            id.into(),
            LiveSession {
                master: None,
                writer: None,
                killer: None,
                agent_pid: Some(pid),
                engine: None,
                stop_requested: false,
            },
        );
    };
    let spawn_reader = |pid| {
        let (release, gate) = mpsc::channel();
        let sink = Transcript::open(&dir.join("transcripts"), id).unwrap();
        let reader = host.log_reader(
            id.into(),
            Some(pid),
            Box::new(GatedReader(gate)),
            sink,
            None,
        );
        (release, reader)
    };
    let snapshot = || host.registry.lock().unwrap().sessions().unwrap().remove(0);
    track(41);
    let (release, reader) = spawn_reader(41);
    // Publish the process exit before allowing the output worker to report its failure.
    host.live.lock().unwrap().remove(id);
    host.publish_runtime_state(id, "stopped", Some(0), None)
        .unwrap();
    release.send(()).unwrap();
    reader.join().unwrap();
    let stopped = snapshot();

    let (release, old_reader) = spawn_reader(41);
    track(42);
    host.publish_runtime_state(id, "running", None, None)
        .unwrap();
    release.send(()).unwrap();
    old_reader.join().unwrap();
    let replacement = snapshot();

    let (release, current_reader) = spawn_reader(42);
    host.publish_runtime_state(id, "stopping", None, None)
        .unwrap();
    release.send(()).unwrap();
    current_reader.join().unwrap();
    let stopping = snapshot();
    drop(host);
    std::fs::remove_dir_all(dir).unwrap();
    assert_eq!(stopped.status, "stopped");
    assert_eq!(stopped.exit_code, Some(0));
    assert_eq!(stopped.error, None);
    assert_eq!(replacement.status, "running");
    assert_eq!(
        replacement.error, None,
        "the old reader must not annotate a new engine"
    );
    assert_eq!(stopping.status, "stopping");
    assert_eq!(
        stopping.error.as_deref(),
        Some("Transcript IO: fixture transcript failure")
    );
}

#[test]
fn session_write_does_not_hold_live_lock_across_writer_io() {
    struct GatedWriter {
        entered: std::sync::mpsc::SyncSender<()>,
        release: std::sync::mpsc::Receiver<()>,
    }
    impl std::io::Write for GatedWriter {
        fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
            self.entered.send(()).unwrap();
            self.release.recv().map_err(|_| {
                std::io::Error::new(std::io::ErrorKind::BrokenPipe, "test writer released")
            })?;
            Ok(bytes.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    let dir = std::env::temp_dir().join(format!("ws-f218-{}", Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let host = HostState::new(&dir).unwrap();
    let (entered, writing) = std::sync::mpsc::sync_channel(1);
    let (release, resume) = std::sync::mpsc::sync_channel(1);
    let writer: SharedWriter = Arc::new(Mutex::new(Box::new(GatedWriter {
        entered,
        release: resume,
    })));
    host.live.lock().unwrap().insert(
        "t1".into(),
        LiveSession {
            master: None,
            writer: Some(writer),
            killer: None,
            agent_pid: None,
            engine: None,
            stop_requested: false,
        },
    );
    let host_bg = Arc::clone(&host);
    let handle = thread::spawn(move || {
        host_bg.request("session.write", &json!({"id": "t1", "data": "hello"}))
    });
    writing.recv_timeout(Duration::from_secs(5)).unwrap();
    let live_try = host.live.try_lock();
    let is_contended = matches!(live_try, Err(std::sync::TryLockError::WouldBlock));
    drop(live_try);
    release.send(()).unwrap();
    handle.join().unwrap().unwrap();
    let _ = std::fs::remove_dir_all(&dir);
    assert!(
        !is_contended,
        "session.write held HostState::live lock while blocked on PTY writer"
    );
}

#[cfg(windows)]
#[test]
fn slow_windows_stop_leaves_another_sessions_writer_available() {
    let dir = std::env::temp_dir().join(format!("desktop-stop-latency-{}", Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let host = HostState::new(&dir).unwrap();
    let writer: SharedWriter = Arc::new(Mutex::new(Box::new(Vec::<u8>::new())));
    for (id, pid, writer) in [("victim", 123, None), ("survivor", 456, Some(writer))] {
        host.live.lock().unwrap().insert(
            id.into(),
            LiveSession {
                master: None,
                writer,
                killer: None,
                agent_pid: Some(pid),
                engine: None,
                stop_requested: false,
            },
        );
    }
    let result = host.kill_windows_with("victim", Some(123), |pid| {
        assert_eq!(pid, 123);
        assert!(
            host.live.try_lock().is_err(),
            "capture must pin the current target"
        );
        let host = Arc::clone(&host);
        Ok(move || {
            assert!(
                host.live.try_lock().is_ok(),
                "the stop wait blocks the shared session table"
            );
            host.request("session.write", &json!({"id":"survivor","data":"hello"}))?;
            Ok(())
        })
    });
    drop(host);
    std::fs::remove_dir_all(dir).unwrap();
    result.unwrap();
}
