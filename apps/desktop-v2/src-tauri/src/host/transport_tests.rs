use super::*;
use crate::sessions::HostState;
use serde_json::json;
use std::time::Duration;

// A valid HTTP response after the ordinary IPC deadline, alongside snapshot traffic.
#[test]
fn slow_http_does_not_time_out_or_block_polls() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let client = Client::for_endpoint(Endpoint {
        port: listener.local_addr().unwrap().port(),
        token: "fixture".into(),
        pid: 0,
    });
    let (tx, rx) = std::sync::mpsc::channel();
    let server = thread::spawn(move || {
        let (mut slow, _) = listener.accept().unwrap();
        let request = read_frame(slow.try_clone().unwrap(), REQUEST_FRAME_BYTES).unwrap();
        assert!(request.contains("project.http"));
        let deadline = Instant::now() + Duration::from_secs(17);
        tx.send(()).unwrap();
        let (mut fast, _) = listener.accept().unwrap();
        fast.set_read_timeout(Some(Duration::from_secs(5))).unwrap();
        let mut reader = BufReader::new(fast.try_clone().unwrap());
        let frame = response_frame(&json!({"result":true})).unwrap();
        for _ in 0..24 {
            let poll = read_frame_next(&mut reader, REQUEST_FRAME_BYTES)
                .unwrap()
                .unwrap();
            assert!(poll.contains("snapshot"));
            fast.write_all(&frame).unwrap();
        }
        thread::sleep(deadline.saturating_duration_since(Instant::now()));
        let _ = slow.write_all(&frame);
    });
    let other = client.clone();
    let slow = thread::spawn(move || {
        other.call(
            "project.http",
            json!({"method":"GET","resource":"/api/test"}),
        )
    });
    rx.recv_timeout(Duration::from_secs(5)).unwrap();
    for _ in 0..24 {
        assert_eq!(client.call("snapshot", json!({})).unwrap(), true);
    }
    let response = slow.join().unwrap();
    server.join().unwrap();
    assert_eq!(response, Ok(json!(true)));
}

#[test]
fn sequential_requests_share_one_keep_alive_connection() {
    let dir = std::env::temp_dir().join(format!("desktop-keepalive-{}", Uuid::new_v4()));
    std::fs::create_dir_all(&dir).unwrap();
    let state = HostState::new(&dir).unwrap();
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let token = Uuid::new_v4().to_string();
    let server = {
        let token = token.clone();
        thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            handle(stream, &token, &state).unwrap();
        })
    };
    let client = Client::for_endpoint(Endpoint {
        port,
        token,
        pid: 0,
    });
    // The server accepts exactly one connection: a client that opened a fresh socket
    // per call would leave the later pings unanswered and fail.
    for _ in 0..25 {
        let reply = client.call("ping", json!({})).unwrap();
        assert_eq!(reply["protocol"], 1);
    }
    drop(client);
    server.join().unwrap();
    let _ = std::fs::remove_dir_all(dir);
}

#[test]
fn a_one_shot_older_host_is_reconnected_transparently() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let server = thread::spawn(move || {
        for _ in 0..2 {
            let (mut stream, _) = listener.accept().unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(3)))
                .unwrap();
            let request = read_frame(stream.try_clone().unwrap(), REQUEST_FRAME_BYTES).unwrap();
            assert!(request.contains("\"ping\""));
            stream
                .write_all(&response_frame(&json!({"result":{"protocol":1}})).unwrap())
                .unwrap();
        }
    });
    let client = Client::for_endpoint(Endpoint {
        port,
        token: "fixture".into(),
        pid: 0,
    });
    assert_eq!(client.call("ping", json!({})).unwrap()["protocol"], 1);
    assert_eq!(client.call("ping", json!({})).unwrap()["protocol"], 1);
    server.join().unwrap();
}
