use super::*;

// A stale endpoint can point to a listening port long after the previous host exited.
// A listener alone is not evidence that the directory still has an owner.
#[test]
fn startup_ignores_an_unowned_endpoint_even_if_the_port_answers() {
    let (dir, listener) = fixture();
    let owner = File::create(dir.join("owner.lock")).unwrap();
    let peer = serve_pings(listener, 0);
    let stale = Client::load(&dir).is_ok();
    owner.lock().unwrap();
    let valid = Client::load(&dir).is_ok();
    drop(owner);
    drop(peer);
    std::fs::remove_dir_all(dir).unwrap();
    assert!(valid, "a verified owner must remain reachable");
    assert!(!stale, "used a stale host.json with no owner");
}

#[cfg(windows)]
#[test]
fn startup_keeps_a_busy_owner_instead_of_staging_a_competing_host() {
    let (dir, listener) = fixture();
    let owner = File::create(dir.join("owner.lock")).unwrap();
    owner.lock().unwrap();
    let peer = serve_pings(listener, 2);
    // Missing engine makes an unexpected Windows staging attempt fail before spawn.
    let result = Client::connect_at(Some(&dir.join("missing.exe")), &dir);
    let staged = dir.join("hosts").exists();
    drop(peer);
    drop(owner);
    std::fs::remove_dir_all(dir).unwrap();
    assert!(!staged, "staged another host while owner.lock was held");
    assert_eq!(result.map(|c| c.endpoint.pid), Ok(42));
}

#[test]
fn startup_lock_contention_is_bounded_and_does_not_break_the_other_lease() {
    let (dir, _listener) = fixture();
    let path = dir.join("host.lock");
    let holder = File::create(&path).unwrap();
    holder.lock().unwrap();
    let contender = OpenOptions::new()
        .read(true)
        .write(true)
        .open(path)
        .unwrap();
    assert!(await_launch_lock(&contender, Instant::now())
        .unwrap_err()
        .contains("Timed out"));
    assert!(matches!(
        contender.try_lock(),
        Err(std::fs::TryLockError::WouldBlock)
    ));
    drop(holder);
    await_launch_lock(&contender, Instant::now()).unwrap();
    drop(contender);
    std::fs::remove_dir_all(dir).unwrap();
}

fn fixture() -> (PathBuf, TcpListener) {
    let dir = std::env::temp_dir().join(format!("desktop-start-{}", Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let endpoint = Endpoint {
        port: listener.local_addr().unwrap().port(),
        pid: 42,
        token: Uuid::new_v4().to_string(),
    };
    std::fs::write(
        dir.join("host.json"),
        serde_json::to_vec(&endpoint).unwrap(),
    )
    .unwrap();
    (dir, listener)
}

struct Peer(std::net::SocketAddr, Option<thread::JoinHandle<()>>);
impl Drop for Peer {
    fn drop(&mut self) {
        drop(TcpStream::connect(self.0));
        self.1.take().unwrap().join().unwrap();
    }
}

fn serve_pings(listener: TcpListener, busy: usize) -> Peer {
    let addr = listener.local_addr().unwrap();
    let task = thread::spawn(move || {
        for (index, stream) in listener.incoming().enumerate() {
            let mut stream = stream.unwrap();
            if read_frame(&stream, REQUEST_FRAME_BYTES).is_err() {
                return;
            }
            if index >= busy {
                let reply = json!({"result":{"protocol":1,"pid":42,"engine":true}});
                stream.write_all(&response_frame(&reply).unwrap()).unwrap();
            }
        }
    });
    Peer(addr, Some(task))
}
