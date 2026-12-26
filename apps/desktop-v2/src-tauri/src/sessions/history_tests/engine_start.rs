use super::*;

#[cfg(windows)]
#[test]
fn failed_engine_start_remains_owned_until_the_child_exits() {
    let dir = std::env::temp_dir().join(format!("desktop-startup-stop-{}", Uuid::new_v4()));
    let host = HostState::new(&dir).unwrap();
    // Retrying before the fixture child exits must not launch a second process.
    std::fs::write(dir.join("frontend-disabled"), b"fixture").unwrap();
    let open = |retry| {
        host.request("profile.open", &json!({"retry":retry}))
            .unwrap()
    };
    let current_id = || {
        host.project_events("@profile", 0, None, None).unwrap()["runtimeId"]
            .as_str()
            .unwrap()
            .to_owned()
    };
    assert_eq!(open(false)["status"], "error");
    let id = current_id();
    let owner = Mutex::new(id.clone());
    let mut child = FixtureChild::spawn();
    host.live.lock().unwrap().insert(
        id.clone(),
        LiveSession {
            master: None,
            writer: None,
            killer: None,
            agent_pid: Some(child.0.id()),
            engine: None,
            stop_requested: false,
        },
    );
    host.publish_runtime_state(&id, "starting", None, None)
        .unwrap();

    let message = "WrongStack engine startup timed out after 90 seconds";
    let probe_failure = std::io::Error::other("Fixture could not confirm exit");
    let finished_before_exit =
        host.finish_failed_engine_start(&id, &owner, message, Err(probe_failure));
    let before_exit = open(true);
    let id_before_exit = current_id();
    let tracked_before_exit = host.live.lock().unwrap().contains_key(&id);
    let pending_exit = child.0.try_wait().unwrap();
    assert!(pending_exit.is_none());
    let finished_while_running =
        host.finish_failed_engine_start(&id, &owner, message, Ok(pending_exit));

    child.0.kill().unwrap();
    let exit = child.0.wait().map(Some);
    let finished_after_exit = host.finish_failed_engine_start(&id, &owner, message, exit);
    let after_exit = host.runtime_status("@profile").unwrap();
    let tracked_after_exit = host.live.lock().unwrap().contains_key(&id);
    open(true);
    let id_after_exit = current_id();
    drop(host);
    std::fs::remove_dir_all(dir).unwrap();

    assert_eq!(
        before_exit["status"], "starting",
        "retry may not replace a child whose exit is unconfirmed"
    );
    assert_eq!(id_before_exit, id);
    assert!(tracked_before_exit);
    assert!(!finished_before_exit);
    assert!(!finished_while_running);
    assert!(finished_after_exit);
    assert_eq!(after_exit["status"], "error");
    assert_eq!(after_exit["error"], message);
    assert!(!tracked_after_exit);
    assert_ne!(id_after_exit, id);
}

#[cfg(windows)]
#[test]
fn a_failed_engine_exit_probe_does_not_allow_project_replacement() {
    let dir = std::env::temp_dir().join(format!("desktop-exit-probe-{}", Uuid::new_v4()));
    let repo = dir.join("repo");
    std::fs::create_dir_all(&repo).unwrap();
    let host = HostState::new(&dir).unwrap();
    let project = host
        .registry
        .lock()
        .unwrap()
        .register(repo.to_str().unwrap())
        .unwrap();
    // Fixture startup attempts must never create a second process.
    std::fs::write(dir.join("frontend-disabled"), b"fixture").unwrap();
    let open = |retry| {
        host.request(
            "project.open",
            &json!({"projectId":project.id,"retry":retry}),
        )
        .unwrap()
    };
    assert_eq!(open(false)["status"], "error");
    let current_id = || {
        host.project_events(&project.id, 0, None, None).unwrap()["runtimeId"]
            .as_str()
            .unwrap()
            .to_owned()
    };
    let id = current_id();
    let owner = Mutex::new(id.clone());
    let mut child = FixtureChild::spawn();
    host.live.lock().unwrap().insert(
        id.clone(),
        LiveSession {
            master: None,
            writer: None,
            killer: None,
            agent_pid: Some(child.0.id()),
            engine: None,
            stop_requested: false,
        },
    );
    host.publish_runtime_state(&id, "running", None, None)
        .unwrap();

    let finished = host.finish_engine_exit(
        &id,
        &owner,
        Err(std::io::Error::other("Fixture exit probe failure")),
        None,
    );
    let status_during_retry = open(true)["status"].clone();
    let id_during_retry = current_id();
    let child_still_live = child.0.try_wait().unwrap().is_none();

    // Hold an accepted stop request while the next probe also fails.
    let stop_file = host.own_stop_file(&id);
    std::fs::write(&stop_file, b"").unwrap();
    host.live
        .lock()
        .unwrap()
        .get_mut(&id)
        .unwrap()
        .stop_requested = true;
    host.publish_runtime_state(&id, "stopping", None, None)
        .unwrap();
    let finished_while_stopping = host.finish_engine_exit(
        &id,
        &owner,
        Err(std::io::Error::other("Fixture second exit probe failure")),
        None,
    );
    let status_while_stopping = open(true)["status"].clone();
    let stop_preserved = stop_file.is_file();

    child.0.kill().unwrap();
    let code = child.0.wait().unwrap();
    let finished_after_exit = host.finish_engine_exit(&id, &owner, Ok(code), None);
    let still_tracked = host.live.lock().unwrap().contains_key(&id);
    let stop_after_exit = stop_file.exists();
    let after_exit = host.runtime_status(&project.id).unwrap()["status"].clone();
    open(true);
    let id_after_exit = current_id();
    drop(host);
    std::fs::remove_dir_all(dir).unwrap();

    assert!(child_still_live);
    assert_eq!(
        status_during_retry, "running",
        "a failed exit probe must not allow a new engine to start"
    );
    assert_eq!(id_during_retry, id);
    assert!(!finished, "the same child must still be watched");
    assert!(!finished_while_stopping);
    assert_eq!(status_while_stopping, "stopping");
    assert!(stop_preserved);
    assert!(finished_after_exit);
    assert!(!still_tracked);
    assert!(!stop_after_exit);
    assert_eq!(
        after_exit, "stopped",
        "the accepted stop makes even a hard exit a normal stop"
    );
    assert_ne!(id_after_exit, id);
}

#[test]
fn a_host_started_without_an_engine_takes_one_from_a_later_launch() {
    if std::env::var_os("WRONGSTACK_DESKTOP_ENGINE").is_some()
        || std::env::var_os("WRONGSTACK_DESKTOP_ENTRY").is_some()
    {
        return;
    }
    let dir = std::env::temp_dir().join(format!("desktop-engine-adopt-{}", Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let host = HostState::new(&dir).unwrap();
    assert_eq!(host.request("ping", &json!({})).unwrap()["engine"], false);
    assert!(host.engine_command().unwrap_err().contains("portable"));
    assert!(host
        .request("engine.adopt", &json!({"path":"relative-engine.exe"}))
        .is_err());
    let engine = dir.join("wrongstack-engine.exe");
    std::fs::write(&engine, b"").unwrap();
    let path = engine.to_string_lossy().to_string();
    assert_eq!(
        host.request("engine.adopt", &json!({"path":path})).unwrap()["adopted"],
        true
    );
    assert_eq!(host.request("ping", &json!({})).unwrap()["engine"], true);
    // An engine the host already has is never replaced.
    let other = dir.join("other.exe");
    std::fs::write(&other, b"").unwrap();
    assert_eq!(
        host.request("engine.adopt", &json!({"path":other.to_string_lossy()}))
            .unwrap()["adopted"],
        false
    );
    assert_eq!(
        host.engine_command().unwrap().get_program(),
        engine.as_os_str()
    );
    drop(host);
    std::fs::remove_dir_all(dir).unwrap();
}

#[test]
fn a_conversation_takes_a_running_spare_of_its_workdir_and_engine_and_tells_it_who_it_is() {
    if std::env::var_os("WRONGSTACK_DESKTOP_ENGINE").is_some()
        || std::env::var_os("WRONGSTACK_DESKTOP_ENTRY").is_some()
    {
        return;
    }
    let dir = std::env::temp_dir().join(format!("desktop-spare-{}", Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let host = HostState::new(&dir).unwrap();
    std::fs::create_dir_all(dir.join("transcripts")).unwrap();
    assert!(host.take_spare("w1").is_none(), "no engine, no spare");
    let engine = dir.join("wrongstack-engine.exe");
    std::fs::write(&engine, b"").unwrap();
    host.request("engine.adopt", &json!({"path": engine.to_string_lossy()}))
        .unwrap();
    let current = command_identity(&host.engine_command().unwrap());
    let spare = |id: &str, workdir: &str, engine: &str| SpareEngine {
        runtime_id: id.into(),
        workdir: workdir.into(),
        engine: engine.into(),
        claimed: Arc::new(Mutex::new(None)),
        owner: Arc::new(Mutex::new(id.into())),
        started: std::time::Instant::now(),
    };
    let idle = || LiveSession {
        master: None,
        writer: None,
        killer: None,
        agent_pid: None,
        engine: None,
        stop_requested: false,
    };
    {
        let mut spares = host.spares.lock().unwrap();
        spares.push(spare("gone", "w1", &current));
        spares.push(spare("old", "w1", "older engine"));
        spares.push(spare("other", "w2", &current));
        let mut aged = spare("aged", "w1", &current);
        // Leave the final minute of the three-minute lease for shutdown safety.
        aged.started = std::time::Instant::now() - Duration::from_secs(120);
        spares.push(aged);
        spares.push(spare("ready", "w1", &current));
        let mut live = host.live.lock().unwrap();
        for id in ["old", "other", "aged", "ready"] {
            live.insert(id.into(), idle());
        }
    }
    let taken = host.take_spare("w1").expect("the running spare of w1");
    assert_eq!(taken.runtime_id, "ready");
    let left: Vec<String> = host
        .spares
        .lock()
        .unwrap()
        .iter()
        .map(|spare| spare.runtime_id.clone())
        .collect();
    assert_eq!(
        left,
        ["gone", "other", "aged"],
        "another engine's spare is dropped; a stopped one and one near its own stop are skipped"
    );
    let (old_claim, _) = host.spare_files("old");
    let stop: Value = serde_json::from_slice(&std::fs::read(&old_claim).unwrap()).unwrap();
    assert_eq!(
        stop,
        json!({"stop": true}),
        "another engine's spare is asked to stop gracefully, not killed"
    );
    assert!(host.take_spare("w1").is_none());

    host.claim_spare(&taken, Some(("2026-11-12/sess_1", true)))
        .unwrap();
    assert!(
        taken.claimed.lock().unwrap().is_some(),
        "the deadline starts"
    );
    let (claim, _) = host.spare_files("ready");
    let written: Value = serde_json::from_slice(&std::fs::read(&claim).unwrap()).unwrap();
    assert_eq!(written, json!({"resume":"2026-11-12/sess_1","fork":true}));
    assert_eq!(spare_claim(None, None), json!({}));
    assert_eq!(
        spare_claim(None, Some("pro")),
        json!({"systemPromptVariant":"pro"})
    );
    assert_eq!(
        spare_claim(Some(("s", false)), Some("lite")),
        json!({"resume":"s","fork":false,"systemPromptVariant":"lite"})
    );
    drop(host);
    // Best effort: the stop request's grace thread still holds the host (and its registry).
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
#[cfg(windows)]
fn discarded_spare_force_stop_retries_the_same_process() {
    let dir = std::env::temp_dir().join(format!("desktop-spare-force-retry-{}", Uuid::new_v4()));
    let host = HostState::new(&dir).unwrap();
    let id = "discarded-spare";
    let mut child = FixtureChild::spawn();
    let pid = child.0.id();
    host.live.lock().unwrap().insert(
        id.into(),
        LiveSession {
            master: None,
            writer: None,
            killer: None,
            agent_pid: Some(pid),
            engine: None,
            // A conversation may already have asked it to stop before adoption rolled back.
            stop_requested: true,
        },
    );
    std::fs::create_dir(host.spare_files(id).0).unwrap();
    let attempts = Arc::new(Mutex::new(Vec::new()));
    let calls = Arc::clone(&attempts);
    host.stop_spare_with(
        id.into(),
        move |host, target, expected_pid| {
            let attempt = {
                let mut entries = calls.lock().unwrap();
                entries.push(expected_pid);
                entries.len()
            };
            if attempt == 1 {
                return Err("Fixture force stop failed".into());
            }
            assert_eq!(attempt, 2);
            host.kill(target, expected_pid).unwrap();
            child.0.wait().unwrap();
            host.live.lock().unwrap().remove(target);
            Ok(Value::Null)
        },
        |_| {},
    )
    .unwrap()
    .join()
    .unwrap();
    let tracked = host.live.lock().unwrap().contains_key(id);
    let requested = attempts.lock().unwrap().clone();
    drop(host);
    std::fs::remove_dir_all(dir).unwrap();
    println!("EXPECTED: retry force stop using the discarded spare's PID");
    println!("ACTUAL: calls {requested:?}, still tracked {tracked}");
    assert_eq!(requested, [Some(pid), Some(pid)]);
    assert!(!tracked);
}

#[test]
fn discarded_spare_can_exit_from_its_graceful_claim() {
    let dir = std::env::temp_dir().join(format!("desktop-spare-grace-{}", Uuid::new_v4()));
    let host = HostState::new(&dir).unwrap();
    let id = "graceful-spare";
    assert!(host
        .stop_spare_with(
            id.into(),
            |_, _, _| panic!("an absent spare cannot be stopped"),
            |_| panic!("an absent spare has no watchdog"),
        )
        .is_none());
    let (claim, _) = host.spare_files(id);
    assert!(!claim.exists());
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
    let worker_host = Arc::clone(&host);
    host.stop_spare_with(
        id.into(),
        |_, _, _| panic!("the spare exits during its graceful window"),
        move |_| {
            let stop: Value = serde_json::from_slice(&std::fs::read(&claim).unwrap()).unwrap();
            assert_eq!(stop, json!({"stop":true}));
            assert!(
                worker_host
                    .live
                    .lock()
                    .unwrap()
                    .remove(id)
                    .unwrap()
                    .stop_requested
            );
        },
    )
    .unwrap()
    .join()
    .unwrap();
    assert!(!host.live.lock().unwrap().contains_key(id));
    drop(host);
    std::fs::remove_dir_all(dir).unwrap();
}
