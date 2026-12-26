use super::*;

#[test]
fn restore_requires_a_source_and_refuses_alternate_roots_before_creating_tabs() {
    let dir = std::env::temp_dir().join(format!("desktop-restore-contract-{}", Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let host = HostState::new(&dir).unwrap();
    assert!(host
        .request("session.restore", &json!({}))
        .unwrap_err()
        .contains("Missing history source"));
    assert!(host
        .request(
            "session.open",
            &json!({"history":{"id":"sess_ok","mode":"resume"}})
        )
        .unwrap_err()
        .contains("session.restore"));
    assert!(host
        .request(
            "session.restore",
            &json!({"history":{"id":"sess_ok","mode":"resume"},"workdir":"outside"})
        )
        .unwrap_err()
        .contains("project root"));
    assert!(host.registry.lock().unwrap().sessions().unwrap().is_empty());
    drop(host);
    std::fs::remove_dir_all(dir).unwrap();
}

/// How long a reconnect test waits for one step on another thread. Windows serializes
/// process creation inside a process, so in a loaded suite a step that spawns its fixture
/// can take several seconds; a hang still fails, it just takes longer to report.
#[cfg(windows)]
const RECONNECT_STEP_WAIT: Duration = Duration::from_secs(30);

#[test]
#[cfg(windows)]
fn stop_survives_failed_spare_adoption_during_reconnect() {
    use std::sync::mpsc;

    let dir = std::env::temp_dir().join(format!("desktop-stop-adopt-{}", Uuid::new_v4()));
    let host = HostState::new(&dir).unwrap();
    let id = "reconnecting-conversation";
    let spare_id = "provisional-spare";
    {
        let registry = host.registry.lock().unwrap();
        let project = registry.register(dir.to_str().unwrap()).unwrap();
        registry
            .insert(&Session {
                id: id.into(),
                project_id: project.id,
                kind: "agent".into(),
                title: "Spare rollback fixture".into(),
                workdir: dir.to_string_lossy().into(),
                status: "stopped".into(),
                created_at: now(),
                updated_at: now(),
                exit_code: Some(0),
                error: None,
                untitled: false,
            })
            .unwrap();
    }
    let track = |pid| LiveSession {
        master: None,
        writer: None,
        killer: None,
        agent_pid: Some(pid),
        engine: None,
        stop_requested: false,
    };
    let mut spare_child = FixtureChild::spawn();
    let spare_pid = spare_child.0.id();
    host.live
        .lock()
        .unwrap()
        .insert(spare_id.into(), track(spare_pid));
    let owner = Arc::new(Mutex::new(spare_id.into()));
    let spare = SpareEngine {
        runtime_id: spare_id.into(),
        workdir: dir.to_string_lossy().into(),
        engine: "fixture".into(),
        claimed: Arc::new(Mutex::new(None)),
        owner: Arc::clone(&owner),
        started: std::time::Instant::now(),
    };
    std::fs::create_dir(host.spare_files(spare_id).0).unwrap();

    let (provisional, assigned) = mpsc::channel();
    let (release, gate) = mpsc::channel();
    let (replacement, started) = mpsc::channel();
    let worker_host = Arc::clone(&host);
    let worker = thread::spawn(move || {
        let reconnect = json!({"id":id,"history":{"id":"sess_fixture","mode":"resume"}});
        // Keep the real claim, rollback and startup completion paths, with explicit process
        // fixtures in place of engine boot and a gate before the failing claim rename.
        worker_host.reconnect_with_engine_start(&reconnect, |session, history| {
            let adopted =
                worker_host.adopt_spare_with_claim(&spare, &session.id, history, |next, claim| {
                    provisional.send(()).unwrap();
                    gate.recv_timeout(RECONNECT_STEP_WAIT).unwrap();
                    std::fs::rename(next, claim).map_err(err)
                });
            assert!(adopted.is_err(), "a directory blocks the real claim rename");
            let cold = FixtureChild::spawn();
            worker_host
                .live
                .lock()
                .unwrap()
                .insert(session.id.clone(), track(cold.0.id()));
            replacement.send(cold).unwrap();
            Ok(())
        })
    });
    assigned.recv_timeout(RECONNECT_STEP_WAIT).unwrap();
    assert_eq!(host.live.lock().unwrap()[id].agent_pid, Some(spare_pid));
    let stop = host.request("session.kill", &json!({"id":id}));
    let targeted_spare = host.own_stop_file(spare_id).is_file();
    release.send(()).unwrap();
    let mut cold = started.recv_timeout(RECONNECT_STEP_WAIT).unwrap();
    worker.join().unwrap().unwrap();
    let cold_stop_requested = host.live.lock().unwrap()[id].stop_requested;
    let cold_stop_file = host.own_stop_file(id).is_file();
    let returned_owner = owner.lock().unwrap().clone();

    for child in [&mut spare_child, &mut cold] {
        let _ = child.0.kill();
        child.0.wait().unwrap();
    }
    host.release_engine(spare_id, &owner);
    host.release_engine(id, &Mutex::new(id.into()));
    drop(host);
    let _ = std::fs::remove_dir_all(dir);

    println!("EXPECTED: an acknowledged stop survives rollback and reaches the cold replacement");
    println!("ACTUAL: stop {stop:?}, provisional marker {targeted_spare}, replacement flag {cold_stop_requested}, replacement marker {cold_stop_file}");
    assert_eq!(stop, Ok(Value::Null));
    assert_eq!(returned_owner, spare_id);
    assert!(targeted_spare);
    assert!(cold_stop_requested);
    assert!(cold_stop_file);
}

#[test]
#[cfg(windows)]
fn stop_during_reconnect_reaches_the_replacement_engine() {
    use std::sync::mpsc;

    let dir = std::env::temp_dir().join(format!("desktop-stop-reconnect-{}", Uuid::new_v4()));
    let host = HostState::new(&dir).unwrap();
    let id = "reconnecting-conversation";
    {
        let registry = host.registry.lock().unwrap();
        let project = registry.register(dir.to_str().unwrap()).unwrap();
        registry
            .insert(&Session {
                id: id.into(),
                project_id: project.id,
                kind: "agent".into(),
                title: "Reconnect fixture".into(),
                workdir: dir.to_string_lossy().into(),
                status: "stopped".into(),
                created_at: now(),
                updated_at: now(),
                exit_code: Some(0),
                error: None,
                untitled: false,
            })
            .unwrap();
    }
    let reconnect = json!({"id":id,"history":{"id":"sess_fixture","mode":"resume"}});
    let (start_ready, begin) = mpsc::channel();
    let (release, gate) = mpsc::channel();
    let (child, started) = mpsc::channel();
    let worker_host = Arc::clone(&host);
    let worker = thread::spawn(move || {
        worker_host.reconnect_with_engine_start(&reconnect, |session, _| {
            start_ready.send(()).unwrap();
            gate.recv_timeout(RECONNECT_STEP_WAIT).unwrap();
            let replacement = FixtureChild::spawn();
            worker_host.live.lock().unwrap().insert(
                session.id.clone(),
                LiveSession {
                    master: None,
                    writer: None,
                    killer: None,
                    agent_pid: Some(replacement.0.id()),
                    engine: None,
                    stop_requested: false,
                },
            );
            child.send(replacement).unwrap();
            Ok(())
        })
    });
    begin.recv_timeout(RECONNECT_STEP_WAIT).unwrap();
    assert_eq!(
        host.registry.lock().unwrap().sessions().unwrap()[0].status,
        "starting"
    );
    assert!(!host.live.lock().unwrap().contains_key(id));
    let early_stop = host.request("session.kill", &json!({"id":id}));
    release.send(()).unwrap();
    let mut replacement = started.recv_timeout(RECONNECT_STEP_WAIT).unwrap();
    assert_eq!(worker.join().unwrap().unwrap()["id"], id);
    let requested = host.live.lock().unwrap()[id].stop_requested;
    let stop_file = host.stop_file(id);
    let marker_written = stop_file.exists();
    let status = host.registry.lock().unwrap().sessions().unwrap()[0]
        .status
        .clone();
    assert!(replacement.0.try_wait().unwrap().is_none());
    replacement.0.kill().unwrap();
    let exit = replacement.0.wait().unwrap();
    host.finish_engine_exit(id, &Mutex::new(id.into()), Ok(exit), None);
    let live_after_exit = host.live.lock().unwrap().contains_key(id);
    let reconnect = json!({"id":id,"history":{"id":"sess_fixture","mode":"resume"}});
    let failed = host.reconnect_with_engine_start(&reconnect, |_, _| {
        assert_eq!(
            host.request("session.kill", &json!({"id":id})),
            Ok(Value::Null)
        );
        Err("Fixture reconnect failed".into())
    });
    let failure = host.registry.lock().unwrap().sessions().unwrap().remove(0);
    let stop_after_failure = host.request("session.kill", &json!({"id":id}));
    drop(host);
    let _ = std::fs::remove_dir_all(dir);

    println!("EXPECTED: stop is accepted before the replacement is registered and applied to that process");
    println!("ACTUAL: {early_stop:?}, stop flag {requested}, stop marker {marker_written}, state {status}");
    assert_eq!(early_stop, Ok(Value::Null));
    assert!(requested);
    assert!(marker_written);
    assert_eq!(status, "stopping");
    assert!(!live_after_exit);
    assert_eq!(failed, Err("Fixture reconnect failed".into()));
    assert_eq!(failure.error.as_deref(), Some("Fixture reconnect failed"));
    assert_eq!(stop_after_failure, Err("Session is not running".into()));
}

#[test]
fn reconnect_takes_over_a_running_spare_and_keeps_the_conversation_id() {
    if std::env::var_os("WRONGSTACK_DESKTOP_ENGINE").is_some()
        || std::env::var_os("WRONGSTACK_DESKTOP_ENTRY").is_some()
    {
        return;
    }
    let dir = std::env::temp_dir().join(format!("desktop-reconnect-spare-{}", Uuid::new_v4()));
    let project_dir = dir.join("project");
    std::fs::create_dir_all(&project_dir).unwrap();
    let host = HostState::new(&dir).unwrap();
    // An engine file that cannot start: a cold boot shows as an error, a spare never boots.
    let engine = dir.join("wrongstack-engine.exe");
    std::fs::write(&engine, b"").unwrap();
    host.request("engine.adopt", &json!({"path": engine.to_string_lossy()}))
        .unwrap();
    let current = command_identity(&host.engine_command().unwrap());
    let project = host
        .registry
        .lock()
        .unwrap()
        .register(project_dir.to_str().unwrap())
        .unwrap();
    let workdir = project_dir.to_string_lossy().to_string();
    let record = || {
        let s = Session {
            id: Uuid::new_v4().to_string(),
            project_id: project.id.clone(),
            title: "test".into(),
            kind: "agent".into(),
            workdir: workdir.clone(),
            status: "interrupted".into(),
            created_at: now(),
            updated_at: now(),
            exit_code: None,
            error: None,
            untitled: false,
        };
        host.registry.lock().unwrap().insert(&s).unwrap();
        s.id
    };
    let pool = |id: &str| {
        let owner = Arc::new(Mutex::new(id.to_owned()));
        let claimed = Arc::new(Mutex::new(None));
        host.spares.lock().unwrap().push(SpareEngine {
            runtime_id: id.into(),
            workdir: workdir.clone(),
            engine: current.clone(),
            claimed: Arc::clone(&claimed),
            owner: Arc::clone(&owner),
            started: std::time::Instant::now(),
        });
        host.live.lock().unwrap().insert(
            id.into(),
            LiveSession {
                master: None,
                writer: None,
                killer: None,
                // No such process: a hard stop must never be reached in this test.
                agent_pid: Some(u32::MAX),
                engine: None,
                stop_requested: false,
            },
        );
        (owner, claimed)
    };
    let resume = |id: &str| json!({"id": id, "history": {"id": "sess_ok", "mode": "resume"}});
    let status = |id: &str| {
        host.registry
            .lock()
            .unwrap()
            .sessions()
            .unwrap()
            .into_iter()
            .find(|s| s.id == id)
            .map(|s| s.status)
    };

    // A spare of the workdir becomes the conversation's engine, under the conversation's id.
    let conversation = record();
    let (owner, claimed) = pool("spare-1");
    let owners = Arc::strong_count(&host);
    host.request("session.reconnect", &resume(&conversation))
        .unwrap();
    assert_eq!(
        Arc::strong_count(&host),
        owners,
        "no speculative refill worker"
    );
    assert_eq!(status(&conversation).as_deref(), Some("starting"));
    assert_eq!(
        *owner.lock().unwrap(),
        conversation,
        "exit reports go to the conversation"
    );
    assert!(claimed.lock().unwrap().is_some(), "its start deadline runs");
    {
        let live = host.live.lock().unwrap();
        assert!(live.contains_key(&conversation));
        assert!(!live.contains_key("spare-1"));
    }
    assert!(host.spares.lock().unwrap().is_empty());
    let (claim, _) = host.spare_files("spare-1");
    let written: Value = serde_json::from_slice(&std::fs::read(&claim).unwrap()).unwrap();
    assert_eq!(written, json!({"resume": "sess_ok", "fork": false}));
    assert_eq!(
        host.registry.lock().unwrap().sessions().unwrap().len(),
        1,
        "no record is made for the spare"
    );
    // A stop for the conversation reaches the stop file the spare was started with.
    assert_eq!(host.stop_file(&conversation), host.own_stop_file("spare-1"));
    host.stop(&conversation).unwrap();
    assert!(host.own_stop_file("spare-1").exists());
    assert!(!host.own_stop_file(&conversation).exists());
    host.release_engine("spare-1", &owner);
    assert!(!host.live.lock().unwrap().contains_key(&conversation));
    assert!(!host.own_stop_file("spare-1").exists());
    assert_eq!(
        host.stop_file(&conversation),
        host.own_stop_file(&conversation)
    );

    // Hold selection of a warm spare until Stop has arrived for the starting conversation.
    let queued_stop = record();
    let (owner, _) = pool("spare-queued-stop");
    let selection_gate = host.spares.lock().unwrap();
    let reconnect_host = Arc::clone(&host);
    let reconnect_params = resume(&queued_stop);
    let reconnect =
        thread::spawn(move || reconnect_host.request("session.reconnect", &reconnect_params));
    let deadline = std::time::Instant::now() + Duration::from_secs(5);
    while status(&queued_stop).as_deref() != Some("starting") {
        assert!(
            std::time::Instant::now() < deadline,
            "warm reconnect never started"
        );
        thread::yield_now();
    }
    let stop = host.request("session.kill", &json!({"id":queued_stop}));
    drop(selection_gate);
    reconnect.join().unwrap().unwrap();
    let warm_status = status(&queued_stop);
    let stopped_spare = host.own_stop_file("spare-queued-stop").is_file();
    host.release_engine("spare-queued-stop", &owner);
    assert_eq!(stop, Ok(Value::Null));
    assert_eq!(warm_status.as_deref(), Some("stopping"));
    assert!(stopped_spare);

    // A spare that cannot be told goes back and stops; the conversation boots its own engine.
    let second = record();
    let (owner, claimed) = pool("spare-2");
    let (blocked, _) = host.spare_files("spare-2");
    std::fs::create_dir_all(blocked.join("occupied")).unwrap();
    let cold = host.request("session.reconnect", &resume(&second));
    assert!(
        cold.is_err(),
        "the engine file cannot start: the cold boot ran"
    );
    assert_eq!(status(&second).as_deref(), Some("error"));
    assert_eq!(*owner.lock().unwrap(), "spare-2");
    assert!(claimed.lock().unwrap().is_none());
    assert!(host.live.lock().unwrap().contains_key("spare-2"));
    assert_eq!(host.stop_file(&second), host.own_stop_file(&second));

    // Without a spare, reconnect boots an engine exactly as before.
    let third = record();
    assert!(host.request("session.reconnect", &resume(&third)).is_err());
    assert_eq!(status(&third).as_deref(), Some("error"));
    drop(host);
    // Best effort: stop-grace threads still hold the host.
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn prewarm_warms_only_for_a_stopped_agent_conversation() {
    let dir = std::env::temp_dir().join(format!("desktop-prewarm-{}", Uuid::new_v4()));
    let project_dir = dir.join("project");
    std::fs::create_dir_all(&project_dir).unwrap();
    let host = HostState::new(&dir).unwrap();
    let project = host
        .registry
        .lock()
        .unwrap()
        .register(project_dir.to_str().unwrap())
        .unwrap();
    let record = |kind: &str, status: &str| {
        let s = Session {
            id: Uuid::new_v4().to_string(),
            project_id: project.id.clone(),
            title: "test".into(),
            kind: kind.into(),
            workdir: project_dir.to_string_lossy().into(),
            status: status.into(),
            created_at: now(),
            updated_at: now(),
            exit_code: None,
            error: None,
            untitled: false,
        };
        host.registry.lock().unwrap().insert(&s).unwrap();
        s.id
    };
    let warm = |id: &str| host.request("session.prewarm", &json!({ "id": id }));
    assert!(warm("missing").unwrap_err().contains("Unknown session"));
    for (kind, status) in [
        ("agent", "running"),
        ("agent", "starting"),
        ("terminal", "stopped"),
    ] {
        assert_eq!(warm(&record(kind, status)).unwrap()["warming"], false);
    }
    // Without an engine the background start ends at once; the request itself only asks.
    // A machine with an engine configured would boot a real one here: skip that part.
    if host.engine_command().is_ok() {
        return;
    }
    assert_eq!(
        warm(&record("agent", "interrupted")).unwrap()["warming"],
        true
    );
    assert!(host.spares.lock().unwrap().is_empty());
    drop(host);
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn removal_and_reconnect_exclude_competing_requests_for_the_same_session() {
    let dir = std::env::temp_dir().join(format!("desktop-remove-reconnect-{}", Uuid::new_v4()));
    let host = HostState::new(&dir).unwrap();
    let id = "session-to-remove";
    {
        let registry = host.registry.lock().unwrap();
        let project = registry.register(dir.to_str().unwrap()).unwrap();
        registry
            .insert(&Session {
                id: id.into(),
                project_id: project.id,
                title: "Session lifecycle".into(),
                kind: "agent".into(),
                workdir: dir.to_string_lossy().into(),
                status: "stopped".into(),
                created_at: now(),
                updated_at: now(),
                exit_code: None,
                error: None,
                untitled: false,
            })
            .unwrap();
    }
    let transcript = dir.join("transcripts").join(format!("{id}.jsonl"));
    std::fs::write(&transcript, b"test transcript").unwrap();
    let remove = || host.request("session.remove", &json!({"id": id}));
    let reconnect = || {
        host.request(
            "session.reconnect",
            &json!({"id": id, "history": {"id": "sess_ok", "mode": "resume"}}),
        )
    };
    {
        let _removing = host
            .begin_session_change(id, SessionChange::Removing)
            .unwrap();
        assert!(reconnect().unwrap_err().contains("being removed"));
        assert!(remove().unwrap_err().contains("being removed"));
        assert!(host
            .begin_session_change(
                "another-session",
                SessionChange::Reconnecting {
                    stop_when_started: false
                },
            )
            .is_ok());
    }
    {
        let _reconnecting = host
            .begin_session_change(
                id,
                SessionChange::Reconnecting {
                    stop_when_started: false,
                },
            )
            .unwrap();
        assert!(remove().unwrap_err().contains("still running"));
        assert!(transcript.exists());
    }
    assert!(host
        .request("session.kill", &json!({"id": id}))
        .unwrap_err()
        .contains("Session is not running"));
    remove().unwrap();
    assert!(!transcript.exists());
    assert!(reconnect().unwrap_err().contains("Unknown session"));
    assert!(remove().unwrap_err().contains("Unknown session"));
    assert!(remove().unwrap_err().contains("Unknown session"));
    drop(host);
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn reconnect_refuses_unknown_terminal_active_and_forked_conversations() {
    let dir = std::env::temp_dir().join(format!("desktop-reconnect-{}", Uuid::new_v4()));
    let project_dir = dir.join("project");
    std::fs::create_dir_all(&project_dir).unwrap();
    let host = HostState::new(&dir).unwrap();
    let project = host
        .registry
        .lock()
        .unwrap()
        .register(project_dir.to_str().unwrap())
        .unwrap();
    let record = |kind: &str, status: &str| {
        let s = Session {
            id: Uuid::new_v4().to_string(),
            project_id: project.id.clone(),
            title: "test".into(),
            kind: kind.into(),
            workdir: project_dir.to_string_lossy().into(),
            status: status.into(),
            created_at: now(),
            updated_at: now(),
            exit_code: None,
            error: None,
            untitled: false,
        };
        host.registry.lock().unwrap().insert(&s).unwrap();
        s.id
    };
    let resume = |id: &str| json!({"id": id, "history": {"id": "sess_ok", "mode": "resume"}});
    assert!(host
        .request("session.reconnect", &json!({"id": "missing"}))
        .unwrap_err()
        .contains("Missing history source"));
    assert!(host
        .request("session.reconnect", &resume("missing"))
        .unwrap_err()
        .contains("Unknown session"));
    let terminal = record("terminal", "stopped");
    assert!(host
        .request("session.reconnect", &resume(&terminal))
        .unwrap_err()
        .contains("Only agent conversations"));
    let running = record("agent", "running");
    assert!(host
        .request("session.reconnect", &resume(&running))
        .unwrap_err()
        .contains("still running"));
    // The exit observer releases the process entry before publishing the final status.
    let stopping = record("agent", "stopping");
    let reconnect = host.request("session.reconnect", &resume(&stopping));
    let status = host
        .registry
        .lock()
        .unwrap()
        .sessions()
        .unwrap()
        .into_iter()
        .find(|s| s.id == stopping)
        .unwrap()
        .status;
    assert_eq!(
        status, "stopping",
        "reconnect must wait for the old engine's final state, got {reconnect:?}"
    );
    assert!(reconnect.unwrap_err().contains("still running"));
    let stopped = record("agent", "interrupted");
    assert!(host
        .request(
            "session.reconnect",
            &json!({"id": stopped, "history": {"id": "sess_ok", "mode": "fork"}})
        )
        .unwrap_err()
        .contains("own session"));
    assert!(host
        .request(
            "session.reconnect",
            &json!({"id": stopped, "history": {"id": "../outside", "mode": "resume"}})
        )
        .unwrap_err()
        .contains("Invalid recorded session identity"));
    // Every refusal leaves the conversation as it was.
    let sessions = host.registry.lock().unwrap().sessions().unwrap();
    assert_eq!(
        sessions.iter().find(|s| s.id == stopped).unwrap().status,
        "interrupted"
    );
    drop(host);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_sent_or_queued_prompt_is_what_names_a_conversation() {
    assert_eq!(
        sent_prompt(&json!({"type":"user_message","payload":{"content":"Fix it"}})),
        Some("Fix it")
    );
    assert_eq!(
        sent_prompt(
            &json!({"type":"user_message","payload":{"content":"refined","journalRaw":"original"}})
        ),
        Some("original"),
        "the user's own words, not the refinement"
    );
    assert_eq!(
        sent_prompt(&json!({"type":"queue.add","payload":{"text":"Later"}})),
        Some("Later")
    );
    assert_eq!(sent_prompt(&json!({"type":"abort","payload":{}})), None);
}

#[test]
fn history_identity_refuses_paths_and_unknown_modes_before_launch() {
    assert!(history_source(&json!({})).unwrap().is_none());
    assert_eq!(
        history_source(&json!({"history":{"id":"2026-10-27/sess_01ABC","mode":"fork"}})).unwrap(),
        Some(("2026-10-27/sess_01ABC", true))
    );
    assert_eq!(
        history_source(&json!({"history":{"id":"sess_legacy","mode":"resume"}})).unwrap(),
        Some(("sess_legacy", false))
    );
    for id in [
        "",
        "../foreign",
        "/absolute",
        "C:/foreign",
        "date//id",
        "date\\id",
        "--continue",
    ] {
        assert!(
            history_source(&json!({"history":{"id":id,"mode":"resume"}})).is_err(),
            "{id}"
        );
    }
    assert!(history_source(&json!({"history":{"id":"sess_ok","mode":"new"}})).is_err());
}
