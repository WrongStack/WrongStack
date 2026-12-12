use super::*;
#[cfg(unix)]
use std::os::unix::process::ExitStatusExt;
#[cfg(windows)]
use std::os::windows::process::ExitStatusExt;

#[test]
fn prove_f3119_spare_leak_on_open_error() {
    let dir = std::env::temp_dir().join(format!("desktop-f3119-{}", Uuid::new_v4()));
    let repo = dir.join("repo");
    std::fs::create_dir_all(&repo).unwrap();
    let host = HostState::new(&dir).unwrap();
    let project = host
        .registry
        .lock()
        .unwrap()
        .register(repo.to_str().unwrap())
        .unwrap();
    let workdir_text = host
        .registry
        .lock()
        .unwrap()
        .workdir(&project.id, None)
        .unwrap()
        .to_string_lossy()
        .into_owned();

    // Unaffected control: cold open with blocked prompt_variant_path fails cleanly with no live entry
    {
        let ctrl_id = Uuid::new_v4().to_string();
        std::fs::create_dir_all(host.prompt_variant_path(&ctrl_id)).unwrap();
        let res = host.write_prompt_variant(&ctrl_id, "pro");
        assert!(res.is_err(), "control: blocked prompt_variant_path must fail");
        assert!(
            !host.live.lock().unwrap().contains_key(&ctrl_id),
            "control: cold failure must not leave a live session"
        );
    }

    // Failing case: spare is taken from host.spares, then write_prompt_variant fails
    let spare_id = Uuid::new_v4().to_string();
    let engine_bin = dir.join("fake-engine.bin");
    std::fs::write(&engine_bin, b"stub").unwrap();
    let _ = host.adopt_engine(engine_bin.to_str().unwrap());
    let engine = command_identity(&host.engine_command().unwrap());

    let owner = Arc::new(Mutex::new(spare_id.clone()));
    let claimed = Arc::new(Mutex::new(None));
    host.live.lock().unwrap().insert(
        spare_id.clone(),
        LiveSession {
            master: None,
            writer: None,
            killer: None,
            agent_pid: None,
            engine: None,
            stop_requested: false,
        },
    );
    host.spares.lock().unwrap().push(SpareEngine {
        runtime_id: spare_id.clone(),
        workdir: workdir_text,
        engine,
        claimed,
        owner,
        started: std::time::Instant::now(),
    });
    // Force write_prompt_variant to fail deterministically by placing a directory at its target path.
    std::fs::create_dir_all(host.prompt_variant_path(&spare_id)).unwrap();

    let open_res = host.open(&json!({
        "projectId": project.id,
        "kind": "agent",
        "systemPromptVariant": "pro"
    }));
    assert!(open_res.is_err(), "open must fail when write_prompt_variant fails");
    assert!(
        host.spares.lock().unwrap().is_empty(),
        "setup: take_spare must have consumed the spare"
    );

    let stop_requested = host
        .live
        .lock()
        .unwrap()
        .get(&spare_id)
        .map(|s| s.stop_requested)
        .unwrap_or(true);
    let (claim_file, _) = host.spare_files(&spare_id);
    let stop_claim_written = std::fs::read_to_string(&claim_file)
        .map(|s| s.contains("\"stop\":true"))
        .unwrap_or(false);

    drop(host);
    let _ = std::fs::remove_dir_all(&dir);

    println!("EXPECTED: stop_requested=true stop_claim_written=true");
    println!(
        "ACTUAL:   stop_requested={} stop_claim_written={}",
        stop_requested, stop_claim_written
    );
    assert!(
        stop_requested && stop_claim_written,
        "taken spare must be stopped when open fails before claim_spare"
    );
}

#[test]
fn prove_f3120_finish_failed_start_honors_expected_stop() {
    let dir = std::env::temp_dir().join(format!("desktop-f3120-{}", Uuid::new_v4()));
    let repo = dir.join("repo");
    std::fs::create_dir_all(&repo).unwrap();
    let host = HostState::new(&dir).unwrap();
    let project = host
        .registry
        .lock()
        .unwrap()
        .register(repo.to_str().unwrap())
        .unwrap();

    #[cfg(windows)]
    let nonzero = std::process::ExitStatus::from_raw(1);
    #[cfg(unix)]
    let nonzero = std::process::ExitStatus::from_raw(256);

    // Unaffected control: finish_engine_exit with stop_requested=true reports "stopped" with no error
    {
        let ctrl_id = Uuid::new_v4().to_string();
        let s = Session {
            id: ctrl_id.clone(),
            project_id: project.id.clone(),
            title: "ctrl".into(),
            kind: "agent".into(),
            workdir: repo.to_string_lossy().into(),
            status: "stopping".into(),
            created_at: now(),
            updated_at: now(),
            exit_code: None,
            error: None,
            untitled: false,
        };
        host.registry.lock().unwrap().insert(&s).unwrap();
        host.live.lock().unwrap().insert(
            ctrl_id.clone(),
            LiveSession {
                master: None,
                writer: None,
                killer: None,
                agent_pid: None,
                engine: None,
                stop_requested: true,
            },
        );
        let owner = Mutex::new(ctrl_id.clone());
        assert!(host.finish_engine_exit(&ctrl_id, &owner, Ok(nonzero), None));
        let rec = host
            .registry
            .lock()
            .unwrap()
            .sessions()
            .unwrap()
            .into_iter()
            .find(|s| s.id == ctrl_id)
            .unwrap();
        assert_eq!(rec.status, "stopped", "control: expected stopped");
        assert!(rec.error.is_none(), "control: expected no error");
    }

    // Failing case: finish_failed_engine_start with stop_requested=true must also report "stopped" with no error
    let id = Uuid::new_v4().to_string();
    let s = Session {
        id: id.clone(),
        project_id: project.id.clone(),
        title: "test".into(),
        kind: "agent".into(),
        workdir: repo.to_string_lossy().into(),
        status: "stopping".into(),
        created_at: now(),
        updated_at: now(),
        exit_code: None,
        error: None,
        untitled: false,
    };
    host.registry.lock().unwrap().insert(&s).unwrap();
    host.live.lock().unwrap().insert(
        id.clone(),
        LiveSession {
            master: None,
            writer: None,
            killer: None,
            agent_pid: None,
            engine: None,
            stop_requested: true,
        },
    );
    let owner = Mutex::new(id.clone());
    assert!(host.finish_failed_engine_start(
        &id,
        &owner,
        "Recorded conversation startup timed out",
        Ok(Some(nonzero)),
    ));
    let rec = host
        .registry
        .lock()
        .unwrap()
        .sessions()
        .unwrap()
        .into_iter()
        .find(|s| s.id == id)
        .unwrap();

    drop(host);
    let _ = std::fs::remove_dir_all(&dir);

    println!("EXPECTED: status=\"stopped\" error=None");
    println!("ACTUAL:   status={:?} error={:?}", rec.status, rec.error);
    assert_eq!(rec.status, "stopped");
    assert!(rec.error.is_none());
}

#[test]
fn prove_f3121_claim_spare_rolls_back_on_rename_error() {
    let dir = std::env::temp_dir().join(format!("desktop-f3121-{}", Uuid::new_v4()));
    let repo = dir.join("repo");
    std::fs::create_dir_all(&repo).unwrap();
    let host = HostState::new(&dir).unwrap();

    // Unaffected control: claim_spare succeeds when claim path is writable
    {
        let ctrl_id = Uuid::new_v4().to_string();
        let spare = SpareEngine {
            runtime_id: ctrl_id.clone(),
            workdir: repo.to_string_lossy().into(),
            engine: String::new(),
            claimed: Arc::new(Mutex::new(None)),
            owner: Arc::new(Mutex::new(ctrl_id.clone())),
            started: std::time::Instant::now(),
        };
        assert!(host.claim_spare(&spare, None).is_ok());
        assert!(spare.claimed.lock().unwrap().is_some());
    }

    // Failing case: claim path is a directory so rename fails -> spare.claimed must roll back to None
    let spare_id = Uuid::new_v4().to_string();
    let spare = SpareEngine {
        runtime_id: spare_id.clone(),
        workdir: repo.to_string_lossy().into(),
        engine: String::new(),
        claimed: Arc::new(Mutex::new(None)),
        owner: Arc::new(Mutex::new(spare_id.clone())),
        started: std::time::Instant::now(),
    };
    let (claim_path, _) = host.spare_files(&spare_id);
    std::fs::create_dir_all(&claim_path).unwrap();

    let res = host.claim_spare(&spare, None);
    assert!(res.is_err(), "rename into directory must fail");
    let claimed_after = spare.claimed.lock().unwrap().is_some();

    drop(host);
    let _ = std::fs::remove_dir_all(&dir);

    println!("EXPECTED: claimed_after=false");
    println!("ACTUAL:   claimed_after={}", claimed_after);
    assert!(
        !claimed_after,
        "spare.claimed must be rolled back to None when claim rename fails"
    );
}

#[test]
fn verify_f3120_unexpected_failed_start_still_reports_error() {
    let dir = std::env::temp_dir().join(format!("desktop-f3120-edge-{}", Uuid::new_v4()));
    let repo = dir.join("repo");
    std::fs::create_dir_all(&repo).unwrap();
    let host = HostState::new(&dir).unwrap();
    let project = host
        .registry
        .lock()
        .unwrap()
        .register(repo.to_str().unwrap())
        .unwrap();

    #[cfg(windows)]
    let nonzero = std::process::ExitStatus::from_raw(1);
    #[cfg(unix)]
    let nonzero = std::process::ExitStatus::from_raw(256);

    let id = Uuid::new_v4().to_string();
    let s = Session {
        id: id.clone(),
        project_id: project.id,
        title: "unexpected".into(),
        kind: "agent".into(),
        workdir: repo.to_string_lossy().into(),
        status: "starting".into(),
        created_at: now(),
        updated_at: now(),
        exit_code: None,
        error: None,
        untitled: false,
    };
    host.registry.lock().unwrap().insert(&s).unwrap();
    host.live.lock().unwrap().insert(
        id.clone(),
        LiveSession {
            master: None,
            writer: None,
            killer: None,
            agent_pid: None,
            engine: None,
            stop_requested: false,
        },
    );
    let owner = Mutex::new(id.clone());
    assert!(host.finish_failed_engine_start(
        &id,
        &owner,
        "Engine crashed on boot",
        Ok(Some(nonzero)),
    ));
    let rec = host
        .registry
        .lock()
        .unwrap()
        .sessions()
        .unwrap()
        .into_iter()
        .find(|s| s.id == id)
        .unwrap();
    drop(host);
    let _ = std::fs::remove_dir_all(&dir);

    assert_eq!(rec.status, "error");
    assert_eq!(rec.error.as_deref(), Some("Engine crashed on boot"));
}

