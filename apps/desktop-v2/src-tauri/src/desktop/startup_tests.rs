use super::*;
use std::sync::{atomic::AtomicUsize, atomic::Ordering, Barrier};
use std::time::Duration;

#[test]
fn startup_concurrent_callers_share_a_failure_and_retry_at_two_seconds() {
    let startup = Startup::default();
    let attempts = AtomicUsize::new(0);
    let start = Barrier::new(2);
    let failed_at = Instant::now();
    let fail = || {
        let attempt = attempts.fetch_add(1, Ordering::SeqCst) + 1;
        Err(format!("host unavailable {attempt}"))
    };
    let caller = || {
        start.wait();
        startup.get_with(|| failed_at, fail).err()
    };
    thread::scope(|scope| {
        let other = scope.spawn(caller);
        let first = caller();
        assert_eq!(first.as_deref(), Some("host unavailable 1"));
        assert_eq!(other.join().unwrap(), first);
    });
    let cached = startup.get_with(|| failed_at + Duration::from_millis(1999), fail);
    assert_eq!(cached.err().as_deref(), Some("host unavailable 1"));
    assert_eq!(attempts.load(Ordering::SeqCst), 1);

    let retry = startup.get_with(|| failed_at + Duration::from_secs(2), fail);
    assert_eq!(retry.err().as_deref(), Some("host unavailable 2"));
    assert_eq!(attempts.load(Ordering::SeqCst), 2);
}

#[test]
fn startup_reuses_a_successful_retry_without_opening_another_host() {
    let startup = Startup::default();
    let failed_at = Instant::now();
    let initial = startup.get_with(|| failed_at, || Err("busy".into()));
    assert_eq!(initial.err().as_deref(), Some("busy"));

    let dir = std::env::temp_dir().join(format!("desktop-startup-{}", uuid::Uuid::new_v4()));
    let ready = startup
        .get_with(
            || failed_at + Duration::from_secs(2),
            || {
                Ok(Connected {
                    _leases: vec![crate::desktop_lifetime::attach(&dir).map_err(err)?],
                    client: RwLock::new(Client {
                        endpoint: crate::host::Endpoint {
                            port: 0,
                            token: String::new(),
                            pid: 0,
                        },
                    }),
                    companion_services: None,
                    drafts: Mutex::new(crate::registry::Registry::open(&dir)?),
                })
            },
        )
        .unwrap();
    let reused = startup
        .get_with(
            || failed_at + Duration::from_secs(10),
            || panic!("reopened"),
        )
        .unwrap();
    assert!(Arc::ptr_eq(&ready, &reused));
    drop((ready, reused, startup));
    std::fs::remove_dir_all(dir).unwrap();
}
