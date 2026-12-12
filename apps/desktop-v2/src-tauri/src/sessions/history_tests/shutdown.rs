use super::*;

#[test]
fn force_stop_is_retried_while_the_same_engine_is_tracked() {
    let dir = std::env::temp_dir().join(format!("desktop-stop-retry-{}", Uuid::new_v4()));
    let host = HostState::new(&dir).unwrap();
    let id = "stopping-engine";
    let pid = 41;
    let track_engine = || {
        host.live.lock().unwrap().insert(
            id.into(),
            LiveSession {
                master: None,
                writer: None,
                killer: None,
                agent_pid: Some(pid),
                engine: None,
                stop_requested: true,
            },
        );
    };
    track_engine();
    let mut attempts = 0;
    let mut pauses = Vec::new();
    host.enforce_engine_stop(
        id,
        pid,
        Duration::ZERO,
        |target, expected| {
            assert_eq!((target, expected), (id, pid));
            attempts += 1;
            match attempts {
                1 => Err("Fixture force stop failed".into()),
                2 => Ok(Value::Null), // Acceptance still leaves the exit unconfirmed.
                3 => {
                    host.live.lock().unwrap().remove(id);
                    Ok(Value::Null)
                }
                _ => panic!("continued after the old engine exited"),
            }
        },
        |delay| pauses.push(delay),
    );
    assert_eq!(attempts, 3, "one failure must not end the stop watchdog");
    assert_eq!(pauses, vec![ENGINE_STOP_RETRY; 3]);

    track_engine();
    let mut attempts_before_replacement = 0;
    host.enforce_engine_stop(
        id,
        pid,
        Duration::ZERO,
        |_, _| {
            attempts_before_replacement += 1;
            Err("Fixture force stop failed".into())
        },
        |_| host.live.lock().unwrap().get_mut(id).unwrap().agent_pid = Some(pid + 1),
    );
    assert_eq!(attempts_before_replacement, 1);

    track_engine();
    host.enforce_engine_stop(
        id,
        pid,
        ENGINE_STOP_GRACE,
        |_, _| panic!("graceful exit must not force termination"),
        |_| {
            host.live.lock().unwrap().remove(id);
        },
    );
    drop(host);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn stopping_an_engine_asks_it_through_its_stop_file_first() {
    let dir = std::env::temp_dir().join(format!("desktop-stop-{}", Uuid::new_v4()));
    std::fs::create_dir_all(dir.join("transcripts")).unwrap();
    let host = HostState::new(&dir).unwrap();
    assert!(host.stop("absent").is_err(), "nothing runs under that id");
    host.live.lock().unwrap().insert(
        "engine".into(),
        LiveSession {
            master: None,
            writer: None,
            killer: None,
            // No such process: the hard-stop fallback must never be reached in this test.
            agent_pid: Some(u32::MAX),
            engine: None,
            stop_requested: false,
        },
    );
    let stop_file = host.stop_file("engine");
    let registry = host.registry.lock().unwrap();
    let stopping_host = Arc::clone(&host);
    let stopper = thread::spawn(move || stopping_host.stop("engine"));
    let deadline = std::time::Instant::now() + Duration::from_secs(5);
    while !stop_file.exists() && std::time::Instant::now() < deadline {
        thread::sleep(Duration::from_millis(1));
    }
    let asked = stop_file.exists();
    let held_during_publish = matches!(
        host.live.try_lock(),
        Err(std::sync::TryLockError::WouldBlock)
    );
    drop(registry);
    stopper.join().unwrap().unwrap();
    std::fs::write(&stop_file, b"existing marker").unwrap();
    host.stop("engine").unwrap();
    assert_eq!(std::fs::read(&stop_file).unwrap(), b"existing marker");
    // The engine "exits": the grace thread sees it gone and does nothing more.
    host.live.lock().unwrap().remove("engine");
    drop(host);
    let _ = std::fs::remove_dir_all(dir);
    assert!(
        asked,
        "the engine is asked to stop gracefully before any hard stop"
    );
    assert!(
        held_during_publish,
        "the live engine must remain reserved until the stop state is published"
    );
}

#[test]
fn attached_engines_reject_new_commands_after_stop() {
    use std::sync::mpsc;
    use tungstenite::Message;

    let dir = std::env::temp_dir().join(format!("desktop-stop-send-{}", Uuid::new_v4()));
    let host = HostState::new(&dir).unwrap();
    let id = "stopping-engine";
    let project = host
        .registry
        .lock()
        .unwrap()
        .register(dir.to_str().unwrap())
        .unwrap();
    host.registry
        .lock()
        .unwrap()
        .insert(&Session {
            id: id.into(),
            project_id: project.id.clone(),
            title: "Test conversation".into(),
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
    // Register the runtime IDs without spawning extra children for this connection fixture.
    std::fs::write(dir.join("frontend-disabled"), b"fixture").unwrap();
    host.open_project_runtime(&project.id, false).unwrap();
    host.open_profile_runtime(false).unwrap();
    let runtime_id = |project| {
        host.project_events(project, 0, None, None).unwrap()["runtimeId"]
            .as_str()
            .unwrap()
            .to_owned()
    };
    let project_runtime = runtime_id(&project.id);
    let profile_runtime = runtime_id("@profile");

    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let (observed, received) = mpsc::channel();
    let (ended, finish) = mpsc::channel();
    let server = thread::spawn(move || {
        let (stream, _) = listener.accept().unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(4)))
            .unwrap();
        let mut socket = tungstenite::accept(stream).unwrap();
        for _ in 0..3 {
            observed
                .send(socket.read().unwrap().into_text().unwrap())
                .unwrap();
        }
        finish.recv_timeout(Duration::from_secs(4)).unwrap();
        socket
            .send(Message::Text(
                json!({"type":"session_end","payload":{}})
                    .to_string()
                    .into(),
            ))
            .unwrap();
    });
    let engine = Engine::connect(
        port,
        "fixture",
        &dir.join("transcripts").join(format!("{id}.events.jsonl")),
        true,
    )
    .unwrap();
    let runtimes = [id, project_runtime.as_str(), profile_runtime.as_str()];
    for id in runtimes {
        host.live.lock().unwrap().insert(
            id.into(),
            LiveSession {
                master: None,
                writer: None,
                killer: None,
                agent_pid: Some(u32::MAX),
                engine: Some(Arc::clone(&engine)),
                stop_requested: false,
            },
        );
    }
    for id in [&project_runtime, &profile_runtime] {
        host.publish_runtime_state(id, "running", None, None)
            .unwrap();
    }
    let commands = [
        (
            "engine.send",
            json!({"id":id,"message":{"type":"user_message","payload":{"text":"fixture turn"}}}),
        ),
        (
            "project.send",
            json!({"projectId":project.id,"message":{"type":"goal.list","payload":{}}}),
        ),
        (
            "profile.send",
            json!({"message":{"type":"prefs.get","payload":{}}}),
        ),
    ];
    for (method, params) in &commands {
        host.request(method, params).unwrap();
        let frame: Value =
            serde_json::from_str(&received.recv_timeout(Duration::from_secs(4)).unwrap()).unwrap();
        assert_eq!(frame["type"], params["message"]["type"]);
    }

    for id in runtimes {
        host.request("session.kill", &json!({"id":id})).unwrap();
    }
    let after_stop = commands.map(|(method, params)| host.request(method, &params));
    let writes_after_stop = ["POST", "PUT", "PATCH", "DELETE"].map(|method| {
        [
            host.request(
                "engine.http",
                &json!({"id":id,"method":method,"resource":"/api/fixture"}),
            ),
            host.request(
                "project.http",
                &json!({"projectId":project.id,"method":method,"resource":"/api/fixture"}),
            ),
            host.request(
                "profile.http",
                &json!({"method":method,"resource":"/api/fixture"}),
            ),
        ]
    });
    ended.send(()).unwrap();
    server.join().unwrap();
    let read = || {
        host.request("engine.events", &json!({"id":id,"offset":0}))
            .unwrap()
    };
    let deadline = std::time::Instant::now() + Duration::from_secs(4);
    let terminal = loop {
        let page = read();
        if page["events"]
            .as_array()
            .unwrap()
            .iter()
            .any(|event| event["type"] == "session_end")
        {
            break true;
        }
        if std::time::Instant::now() >= deadline {
            break false;
        }
        thread::yield_now();
    };
    host.live.lock().unwrap().clear();
    drop(host);
    let _ = std::fs::remove_dir_all(dir);
    assert_eq!(
        after_stop,
        std::array::from_fn(|_| Err("Engine is stopping".into()))
    );
    for result in writes_after_stop.into_iter().flatten() {
        assert_eq!(result, Err("Engine is stopping".into()));
    }
    assert!(
        terminal,
        "the final engine event remains readable during shutdown"
    );
}

#[test]
fn late_readiness_does_not_attach_a_stopping_engine() {
    let dir = std::env::temp_dir().join(format!("desktop-stop-ready-{}", Uuid::new_v4()));
    let host = HostState::new(&dir).unwrap();
    let id = "stopping-engine";
    {
        let registry = host.registry.lock().unwrap();
        let project = registry.register(dir.to_str().unwrap()).unwrap();
        registry
            .insert(&Session {
                id: id.into(),
                project_id: project.id,
                title: "Late readiness".into(),
                kind: "agent".into(),
                workdir: dir.to_string_lossy().into(),
                status: "starting".into(),
                created_at: now(),
                updated_at: now(),
                exit_code: None,
                error: None,
                untitled: false,
            })
            .unwrap();
    }
    host.live.lock().unwrap().insert(
        id.into(),
        LiveSession {
            master: None,
            writer: None,
            killer: None,
            agent_pid: Some(u32::MAX),
            engine: None,
            stop_requested: false,
        },
    );
    host.request("session.kill", &json!({"id": id})).unwrap();
    std::fs::remove_file(host.stop_file(id)).unwrap();

    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let server = thread::spawn(move || tungstenite::accept(listener.accept().unwrap().0));
    let engine = Engine::connect(port, "fixture", &dir.join("late.events.jsonl"), true).unwrap();
    let socket = server.join().unwrap().unwrap();
    let attached = {
        let mut live = host.live.lock().unwrap();
        let session = live.get_mut(id).unwrap();
        host.attach_ready_engine(id, session, engine);
        session.engine.is_some()
    };
    let status = host.registry.lock().unwrap().sessions().unwrap()[0]
        .status
        .clone();
    host.live.lock().unwrap().remove(id);
    drop(socket);
    drop(host);
    let _ = std::fs::remove_dir_all(dir);
    assert!(!attached);
    assert_eq!(status, "stopping");
}

#[test]
fn a_stop_asked_for_before_the_engine_is_ready_marks_its_disconnect_as_expected() {
    let dir = std::env::temp_dir().join(format!("desktop-stop-early-{}", Uuid::new_v4()));
    let host = HostState::new(&dir).unwrap();
    let id = "stopping-engine";
    {
        let registry = host.registry.lock().unwrap();
        let project = registry.register(dir.to_str().unwrap()).unwrap();
        registry
            .insert(&Session {
                id: id.into(),
                project_id: project.id,
                title: "Early stop".into(),
                kind: "agent".into(),
                workdir: dir.to_string_lossy().into(),
                status: "starting".into(),
                created_at: now(),
                updated_at: now(),
                exit_code: None,
                error: None,
                untitled: false,
            })
            .unwrap();
    }
    host.live.lock().unwrap().insert(
        id.into(),
        LiveSession {
            master: None,
            writer: None,
            killer: None,
            agent_pid: Some(u32::MAX),
            engine: None,
            stop_requested: false,
        },
    );
    // Accepted while no engine exists yet, so the stop cannot have marked one.
    host.request("session.kill", &json!({"id": id})).unwrap();

    let journal = dir.join("early.events.jsonl");
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let server = thread::spawn(move || tungstenite::accept(listener.accept().unwrap().0));
    let engine = Engine::connect(port, "fixture", &journal, true).unwrap();
    let socket = server.join().unwrap().unwrap();
    let attached = {
        let mut live = host.live.lock().unwrap();
        let session = live.get_mut(id).unwrap();
        host.attach_ready_engine(id, session, engine);
        session.engine.is_some()
    };
    let status = host.registry.lock().unwrap().sessions().unwrap()[0]
        .status
        .clone();
    host.live.lock().unwrap().remove(id);
    // The refused engine then leaves, as one stopping from its stop file does.
    drop(socket);
    let deadline = std::time::Instant::now() + Duration::from_secs(5);
    let disconnected = loop {
        let journaled = std::fs::read_to_string(&journal).ok().and_then(|text| {
            text.lines()
                .filter_map(|line| serde_json::from_str::<Value>(line).ok())
                .find(|frame| frame["type"] == "desktop.disconnected")
        });
        if let Some(frame) = journaled {
            break frame;
        }
        assert!(
            std::time::Instant::now() < deadline,
            "the refused engine's disconnect was never journaled"
        );
        thread::sleep(Duration::from_millis(20));
    };
    drop(host);
    let _ = std::fs::remove_dir_all(dir);
    assert!(!attached);
    assert_eq!(status, "stopping");
    assert_eq!(
        disconnected["payload"]["expected"],
        json!(true),
        "a stop asked for before the engine was ready must not leave an engine-failure frame"
    );
    assert_eq!(disconnected["payload"]["message"], json!(null));
}

#[cfg(windows)]
#[test]
fn force_stop_without_a_stop_file_keeps_shutdown_owned_until_exit() {
    let dir = std::env::temp_dir().join(format!("desktop-stop-file-fallback-{}", Uuid::new_v4()));
    let host = HostState::new(&dir).unwrap();
    let id = "stop-file-blocked";
    let project = host
        .registry
        .lock()
        .unwrap()
        .register(dir.to_str().unwrap())
        .unwrap();
    host.registry
        .lock()
        .unwrap()
        .insert(&Session {
            id: id.into(),
            project_id: project.id,
            title: "Fallback fixture".into(),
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
    let mut child = FixtureChild::spawn();
    host.live.lock().unwrap().insert(
        id.into(),
        LiveSession {
            agent_pid: Some(child.0.id()),
            master: None,
            writer: None,
            killer: None,
            engine: None,
            stop_requested: false,
        },
    );
    // A directory at the stop marker path denies the file write without changing permissions.
    std::fs::create_dir(host.stop_file(id)).unwrap();
    host.request("session.kill", &json!({"id":id})).unwrap();
    let pending = host.live.lock().unwrap()[id].stop_requested;
    let status = host.registry.lock().unwrap().sessions().unwrap()[0]
        .status
        .clone();
    let rejected = host.request(
        "engine.send",
        &json!({"id":id,"message":{"type":"user_message"}}),
    );
    let exit = child.0.wait().unwrap();
    // Deliberately publish the real process exit after observing the accepted stop state.
    let finalized = host.finish_engine_exit(id, &Mutex::new(id.into()), Ok(exit), None);
    let status_after_exit = host.registry.lock().unwrap().sessions().unwrap()[0]
        .status
        .clone();
    let live_after_exit = host.live.lock().unwrap().contains_key(id);
    drop(host);
    let _ = std::fs::remove_dir_all(dir);
    assert_eq!(
        status, "stopping",
        "the fallback must publish the stop before the exit watcher runs"
    );
    assert!(pending);
    assert_eq!(rejected, Err("Engine is stopping".into()));
    assert!(finalized);
    assert_eq!(
        status_after_exit, "stopped",
        "a hard stop the host requested is a normal stop, never an engine failure"
    );
    assert!(!live_after_exit);
}

#[cfg(windows)]
#[test]
fn a_force_stop_targets_only_the_expected_engine_pid() {
    let dir = std::env::temp_dir().join(format!("desktop-force-stop-{}", Uuid::new_v4()));
    let host = HostState::new(&dir).unwrap();
    let program = PathBuf::from(std::env::var_os("SystemRoot").unwrap()).join("System32/PING.EXE");
    let mut command = Command::new(program);
    command
        .args(["-t", "127.0.0.1"])
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    hide(&mut command);
    let mut child = command.spawn().unwrap();
    let pid = child.id();
    host.live.lock().unwrap().insert(
        "engine".into(),
        LiveSession {
            master: None,
            writer: None,
            killer: None,
            agent_pid: Some(pid),
            engine: None,
            stop_requested: false,
        },
    );

    let stale_stop = host.kill("engine", Some(u32::MAX));
    let after_stale_stop = child.try_wait();
    let current_stop = host.kill("engine", Some(pid));
    let after_current_stop = child.try_wait();
    let _ = child.kill();
    let _ = child.wait();
    drop(host);
    let _ = std::fs::remove_dir_all(dir);

    assert!(stale_stop.is_ok());
    assert!(after_stale_stop.unwrap().is_none());
    assert!(current_stop.is_ok(), "{current_stop:?}");
    assert!(after_current_stop.unwrap().is_some());
}
