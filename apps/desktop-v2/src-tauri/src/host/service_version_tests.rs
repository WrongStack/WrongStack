use super::*;
#[test]
fn native_client_preserves_fractional_revision_tokens_in_both_directions() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let expected = "1793127358526.4639".parse::<f64>().unwrap();
    let peer = thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(3)))
            .unwrap();
        let request = read_frame(stream.try_clone().unwrap(), REQUEST_FRAME_BYTES).unwrap();
        assert!(request.contains("1793127358526.4639"));
        stream
            .write_all(b"{\"result\":{\"mtimeMs\":1793127358526.4639,\"control\":42}}\n")
            .unwrap();
    });
    let client = Client {
        endpoint: Endpoint {
            port,
            token: "fixture".into(),
            pid: 0,
        },
    };
    let response = client
        .call("profile.send", json!({"baseMtimeMs":expected}))
        .unwrap();
    peer.join().unwrap();
    assert_eq!(response["control"], 42);
    assert_eq!(
        response["mtimeMs"].as_f64().unwrap().to_bits(),
        expected.to_bits()
    );
}
#[test]
fn engines_run_from_a_private_copy_so_installers_can_replace_the_bundled_one() {
    let dir = std::env::temp_dir().join(format!("desktop-engine-stage-{}", Uuid::new_v4()));
    let install = dir.join("install");
    std::fs::create_dir_all(&install).unwrap();
    let bundled = install.join(ENGINE_FILE_NAME);
    std::fs::write(&bundled, b"engine-v1").unwrap();
    let data = dir.join("data");
    let adopted = stage_engine(&data, &bundled).unwrap();
    let (_, started) = stage_session_host(&data, Some(&bundled)).unwrap();
    let started = started.unwrap();
    if cfg!(windows) {
        for (staged, kind) in [(&adopted, "engines"), (&started, "hosts")] {
            assert!(staged.starts_with(data.join(kind)), "{}", staged.display());
            assert_eq!(staged.file_name().unwrap(), ENGINE_FILE_NAME);
            assert_eq!(std::fs::read(staged).unwrap(), b"engine-v1");
        }
        assert!(started
            .parent()
            .unwrap()
            .join(SESSION_HOST_FILE_NAME)
            .is_file());
    } else {
        assert_eq!(adopted, bundled);
        assert_eq!(started, bundled);
    }
    std::fs::remove_dir_all(dir).unwrap();
}
#[test]
fn only_a_release_build_retires_other_release_builds_and_only_when_alone() {
    let own = "a".repeat(64);
    let other = "b".repeat(64);
    assert!(retires_sibling(&own, &other, false));
    assert!(
        !retires_sibling(&own, &other, true),
        "another desktop may own it"
    );
    assert!(!retires_sibling(&own, &own, false), "its own folder");
    assert!(!retires_sibling(&own, "development", false));
    assert!(!retires_sibling("development", &other, false));
}
/// The user's case: the host is gone, its engine died, and the project daemons that engine
/// started kept running from the private engine copy, reused by newer clients for hours.
#[cfg(windows)]
#[test]
fn an_exited_host_takes_the_processes_still_running_from_its_engine_copy_with_it() {
    check_exited_host_engine_cleanup(false);
    check_exited_host_engine_cleanup(true);
}

#[cfg(windows)]
fn check_exited_host_engine_cleanup(verbatim: bool) {
    use std::os::windows::process::CommandExt;
    let dir = std::env::temp_dir().join(format!("desktop-orphans-{}", Uuid::new_v4()));
    let bin = dir.join("hosts").join(Uuid::new_v4().to_string());
    std::fs::create_dir_all(&bin).unwrap();
    let engine = bin.join(ENGINE_FILE_NAME);
    std::fs::copy(r"C:\Windows\System32\PING.EXE", &engine).unwrap();
    let mut orphan = Command::new(&engine)
        .args(["-n", "60", "127.0.0.1"])
        .creation_flags(0x08000000)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
    // A process with the same image name in a different directory must survive.
    let other = dir.join(ENGINE_FILE_NAME);
    std::fs::copy(r"C:\Windows\System32\PING.EXE", &other).unwrap();
    let mut bystander = Command::new(other)
        .args(["-n", "60", "127.0.0.1"])
        .creation_flags(0x08000000)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .unwrap();
    let lookup = if verbatim {
        dir.canonicalize().unwrap()
    } else {
        dir.clone()
    };
    prune_exited_hosts(&lookup);
    let ended = orphan.try_wait().unwrap().is_some() || {
        thread::sleep(Duration::from_millis(500));
        orphan.try_wait().unwrap().is_some()
    };
    let survived = bystander.try_wait().unwrap().is_none();
    let _ = orphan.kill();
    let _ = bystander.kill();
    let _ = orphan.wait();
    let _ = bystander.wait();
    assert!(
        ended,
        "the orphan running from the engine copy must be ended"
    );
    assert!(
        survived,
        "a process running another executable is left alone"
    );
    assert!(!bin.exists(), "the exited host's folder is removed");
    let _ = std::fs::remove_dir_all(dir);
}
#[cfg(windows)]
#[test]
fn a_new_host_removes_the_copies_of_exited_hosts_and_keeps_live_ones() {
    let data = std::env::temp_dir().join(format!("desktop-host-prune-{}", Uuid::new_v4()));
    let bin = |name: &str| {
        let bin = data.join("hosts").join(name);
        std::fs::create_dir_all(&bin).unwrap();
        bin
    };
    // A live host: Windows will not delete its running executable.
    let live = bin("live");
    let system = PathBuf::from(std::env::var_os("SystemRoot").unwrap()).join("System32");
    std::fs::copy(system.join("PING.EXE"), live.join(SESSION_HOST_FILE_NAME)).unwrap();
    std::fs::write(live.join(ENGINE_FILE_NAME), b"engine").unwrap();
    let mut running = Command::new(live.join(SESSION_HOST_FILE_NAME))
        .args(["-n", "30", "127.0.0.1"])
        .stdout(Stdio::null())
        .spawn()
        .unwrap();
    let exited = bin("exited");
    std::fs::write(exited.join(SESSION_HOST_FILE_NAME), b"host").unwrap();
    std::fs::write(exited.join(ENGINE_FILE_NAME), b"engine").unwrap();
    // Left behind when an exited host's engine was still running at the last launch.
    let orphaned = bin("orphaned");
    std::fs::write(orphaned.join(ENGINE_FILE_NAME), b"engine").unwrap();
    let adopted = stage_engine(&data, &live.join(ENGINE_FILE_NAME)).unwrap();

    let (host, _) = stage_session_host(&data, None).unwrap();
    let _ = running.kill();
    let _ = running.wait();
    assert!(live.join(SESSION_HOST_FILE_NAME).is_file());
    assert!(live.join(ENGINE_FILE_NAME).is_file());
    assert!(!exited.exists());
    assert!(!orphaned.exists());
    assert!(
        adopted.is_file(),
        "an engine handed to a running host stays"
    );
    assert!(host.is_file());
    std::fs::remove_dir_all(data).unwrap();
}
#[cfg(windows)]
#[test]
fn a_new_build_also_cleans_the_folders_of_earlier_builds_unless_one_is_staging() {
    let data = std::env::temp_dir().join(format!("desktop-sibling-prune-{}", Uuid::new_v4()));
    let build = |name: &str| data.join(COMPANION_ROOT).join(name);
    let host_copy = |dir: &Path, name: &str, live: bool| {
        let bin = dir.join("hosts").join(name);
        std::fs::create_dir_all(&bin).unwrap();
        std::fs::write(dir.join("host.lock"), b"").unwrap();
        let exe = bin.join(SESSION_HOST_FILE_NAME);
        if live {
            let system = PathBuf::from(std::env::var_os("SystemRoot").unwrap());
            std::fs::copy(system.join("System32").join("PING.EXE"), &exe).unwrap();
            return Some(
                Command::new(&exe)
                    .args(["-n", "30", "127.0.0.1"])
                    .stdout(Stdio::null())
                    .spawn()
                    .unwrap(),
            );
        }
        std::fs::write(&exe, b"host").unwrap();
        None
    };
    host_copy(&data, "main-exited", false);
    host_copy(&build("old"), "old-exited", false);
    let mut running = host_copy(&build("older"), "older-live", true).unwrap();
    host_copy(&build("staging"), "staging-fresh", false);
    let staging_lock = OpenOptions::new()
        .read(true)
        .write(true)
        .open(build("staging").join("host.lock"))
        .unwrap();
    staging_lock.lock().unwrap();
    let current = build("current");
    std::fs::create_dir_all(&current).unwrap();

    let (host, _) = stage_session_host(&current, None).unwrap();
    let _ = running.kill();
    let _ = running.wait();
    drop(staging_lock);
    assert!(!data.join("hosts").join("main-exited").exists());
    assert!(!build("old").join("hosts").join("old-exited").exists());
    assert!(build("older").join("hosts").join("older-live").is_dir());
    assert!(build("staging")
        .join("hosts")
        .join("staging-fresh")
        .is_dir());
    assert!(host.is_file());
    std::fs::remove_dir_all(data).unwrap();
}
#[cfg(windows)]
#[test]
fn a_new_build_drops_the_project_journals_of_builds_no_host_runs() {
    let data = std::env::temp_dir().join(format!("desktop-journal-prune-{}", Uuid::new_v4()));
    let build = |name: &str| {
        let dir = data.join(COMPANION_ROOT).join(name);
        std::fs::create_dir_all(dir.join("transcripts")).unwrap();
        std::fs::write(dir.join("host.lock"), b"").unwrap();
        std::fs::write(dir.join("owner.lock"), b"").unwrap();
        std::fs::write(
            dir.join("transcripts").join("project-a.events.jsonl"),
            b"{}\n",
        )
        .unwrap();
        dir
    };
    let exited = build("exited");
    let running = build("running");
    let owner = OpenOptions::new()
        .read(true)
        .write(true)
        .open(running.join("owner.lock"))
        .unwrap();
    owner.lock().unwrap();
    // The main folder's transcripts are conversations: never pruned.
    std::fs::create_dir_all(data.join("transcripts")).unwrap();
    std::fs::write(data.join("transcripts").join("conversation.jsonl"), b"{}\n").unwrap();
    std::fs::write(data.join("owner.lock"), b"").unwrap();
    std::fs::write(data.join("host.lock"), b"").unwrap();
    let current = data.join(COMPANION_ROOT).join("current");
    std::fs::create_dir_all(&current).unwrap();

    stage_session_host(&current, None).unwrap();
    drop(owner);
    assert!(!exited
        .join("transcripts")
        .join("project-a.events.jsonl")
        .exists());
    assert!(
        running
            .join("transcripts")
            .join("project-a.events.jsonl")
            .is_file(),
        "a build whose host still runs keeps its journals"
    );
    assert!(data
        .join("transcripts")
        .join("conversation.jsonl")
        .is_file());
    std::fs::remove_dir_all(data).unwrap();
}
#[test]
fn does_not_reuse_project_services_from_a_different_engine_build() {
    assert!(can_share_services(
        &json!({"projectApi":1,"engineBuild":engine_build()})
    ));
    assert!(!can_share_services(&json!({"projectApi":1})));
    assert!(!can_share_services(
        &json!({"projectApi":1,"engineBuild":"previous-engine"})
    ));
}
#[test]
fn a_reply_is_one_complete_newline_terminated_frame() {
    let reply = json!({"result":{"events":[{"type":"x","payload":{"text":"é\n"}}]}});
    let frame = super::response_frame(&reply).unwrap();
    assert_eq!(frame.last(), Some(&b'\n'));
    assert_eq!(
        frame.iter().filter(|byte| **byte == b'\n').count(),
        1,
        "JSON escapes embedded newlines, so the frame has exactly one"
    );
    let text = read_frame(&frame[..], RESPONSE_FRAME_BYTES).unwrap();
    assert_eq!(serde_json::from_str::<Value>(&text).unwrap(), reply);
}
/// Compares the old per-token socket writes with one framed write over loopback.
/// `cargo test --release send_page_bench -- --ignored --nocapture`
#[test]
#[ignore]
fn send_page_bench() {
    let events: Vec<Value> = (0..200)
        .map(|i| json!({"type":"sessions.status_update","payload":{"i":i,"text":"x".repeat(1200)}}))
        .collect();
    let reply = json!({"result":{"events":events,"offset":1,"hasMore":true}});
    for framed in [false, true] {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        let reply = reply.clone();
        let server = std::thread::spawn(move || {
            for _ in 0..20 {
                let (mut stream, _) = listener.accept().unwrap();
                if framed {
                    stream
                        .write_all(&super::response_frame(&reply).unwrap())
                        .unwrap();
                } else {
                    serde_json::to_writer(&mut stream, &reply).unwrap();
                    stream.write_all(b"\n").unwrap();
                }
            }
        });
        let started = Instant::now();
        for _ in 0..20 {
            let stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
            read_frame(stream, RESPONSE_FRAME_BYTES).unwrap();
        }
        server.join().unwrap();
        println!(
            "{}: {:.1} ms per page",
            if framed { "framed" } else { "to_writer" },
            started.elapsed().as_secs_f64() * 1000.0 / 20.0
        );
    }
}
#[test]
fn accepts_attachment_frames_and_refuses_over_budget_or_incomplete_frames() {
    assert_eq!(
        read_frame(&b"{}\n"[..], REQUEST_FRAME_BYTES).unwrap(),
        "{}\n"
    );
    let attachment = format!("{{\"data\":\"{}\"}}\n", "x".repeat(1024 * 1024));
    assert!(
        read_frame(attachment.as_bytes(), REQUEST_FRAME_BYTES).is_ok(),
        "An ordinary attachment must fit through the real native frame reader"
    );
    assert!(read_frame(&b"12345\n"[..], 5).is_err());
    assert!(read_frame(&b"{}"[..], REQUEST_FRAME_BYTES).is_err());
}
