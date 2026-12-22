//! The session host owns PTYs beyond app exit. Its engines only belong to the desktop
//! processes using this data directory. OS locks survive renderer reloads, not crashes.
use crate::sessions::HostState;
use std::{
    fs::OpenOptions,
    path::Path,
    sync::Arc,
    thread,
    time::{Duration, Instant},
};

const POLL: Duration = Duration::from_millis(500);
const REOPEN_GRACE: Duration = Duration::from_secs(2);
/// A host nobody can need any more ends itself after this long. Every Desktop build has its own
/// services host, so without this each update left one running until the machine restarted.
const UNUSED_EXIT: Duration = Duration::from_secs(60);

/// How long the host has been without a Desktop, a terminal and an engine, without a break.
#[derive(Default)]
struct Unused(Option<Instant>);
impl Unused {
    fn due(&mut self, unused: bool, now: Instant) -> bool {
        if !unused {
            self.0 = None;
            return false;
        }
        now.saturating_duration_since(*self.0.get_or_insert(now)) >= UNUSED_EXIT
    }
}

#[cfg(any(feature = "desktop", test))]
pub(crate) fn attach(dir: &Path) -> std::io::Result<std::fs::File> {
    attach_with_wait(dir, Duration::from_secs(15), thread::sleep)
}

#[cfg(any(feature = "desktop", test))]
fn attach_with_wait(
    dir: &Path,
    timeout: Duration,
    mut wait: impl FnMut(Duration),
) -> std::io::Result<std::fs::File> {
    std::fs::create_dir_all(dir)?;
    let lease = OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(dir.join("desktop.lock"))?;
    let deadline = Instant::now() + timeout;
    loop {
        match lease.try_lock_shared() {
            Ok(()) => return Ok(lease),
            Err(std::fs::TryLockError::WouldBlock) if Instant::now() < deadline => {
                wait(Duration::from_millis(50));
            }
            Err(std::fs::TryLockError::WouldBlock) => {
                return Err(std::io::Error::new(
                    std::io::ErrorKind::TimedOut,
                    "Timed out waiting for the previous desktop engine shutdown",
                ))
            }
            Err(std::fs::TryLockError::Error(error)) => return Err(error),
        }
    }
}

/// Return the exclusive lease while no Desktop is attached. Only contention, not
/// arbitrary I/O failure, indicates another holder.
fn detached(dir: &Path) -> std::io::Result<Option<std::fs::File>> {
    let file = OpenOptions::new()
        .read(true)
        .write(true)
        .open(dir.join("desktop.lock"))?;
    match file.try_lock() {
        Ok(()) => Ok(Some(file)),
        Err(std::fs::TryLockError::WouldBlock) => Ok(None),
        Err(std::fs::TryLockError::Error(error)) => Err(error),
    }
}

impl HostState {
    pub(crate) fn may_warm_spare(&self) -> bool {
        // Never mistake the watcher's exclusive lock (or another concurrent probe)
        // for a Desktop. A spare is optional, so skip it during a sweep.
        let Ok(_probe) = self.desktop_probe.try_lock() else {
            return false;
        };
        match detached(&self.dir) {
            Ok(lease) => lease.is_none(),
            Err(error) => error.kind() == std::io::ErrorKind::NotFound,
        }
    }
}

/// Separate handles: a shared lock from *any* UI keeps even an idle host attached.
/// A standalone test host without a desktop.lock has no desktop lifecycle to follow.
pub(crate) fn watch(state: &Arc<HostState>) {
    let host = Arc::downgrade(state);
    thread::spawn(move || {
        let mut absent_since = None;
        let mut cleaned = false;
        let mut unused = Unused::default();
        loop {
            thread::sleep(POLL);
            let Some(state) = host.upgrade() else { return };
            let Ok(_probe) = state.desktop_probe.lock() else {
                return;
            };
            let _lease = match detached(&state.dir) {
                Ok(Some(file)) => file,
                Ok(None) => {
                    absent_since = None;
                    cleaned = false;
                    unused = Unused::default();
                    continue;
                }
                Err(_) => {
                    unused = Unused::default();
                    continue;
                }
            };
            if absent_since.get_or_insert_with(Instant::now).elapsed() < REOPEN_GRACE {
                continue;
            }
            // Recheck even after a drain: an in-flight engine launch can
            // register after the last window exits. Never hold the live lock during stop.
            let Ok((engines, nothing_live)) = state.live.lock().map(|live| {
                let engines = live
                    .iter()
                    .filter(|(_, s)| s.master.is_none() && s.agent_pid.is_some())
                    .map(|(id, s)| (id.clone(), s.stop_requested))
                    .collect::<Vec<_>>();
                (engines, live.is_empty())
            }) else {
                continue;
            };
            if engines.is_empty() {
                if !cleaned {
                    cleaned = cleanup_helpers(&state.dir);
                }
                if unused.due(cleaned && nothing_live, Instant::now()) {
                    // Exit while holding the exclusive lease: a Desktop opening right now waits
                    // for it, then finds no owner and starts its own host.
                    eprintln!("Session host ended: no window, terminal or engine left");
                    std::process::exit(0);
                }
                continue;
            }
            cleaned = false;
            unused = Unused::default();
            for (id, stopping) in engines {
                state.retire_project_engine(&id);
                if !stopping {
                    // Uses the same stop file, expected-disconnect marker and PID-checked
                    // 12 s hard-stop deadline as an explicit Stop. All deadlines overlap.
                    if let Err(error) = state.stop(&id) {
                        eprintln!("Desktop engine stop: {error}");
                    }
                }
            }
        }
    });
}

/// A packaged engine can leave project daemons running from its own image. Only
/// sweep the private copy beside this host, never a shared install or dev Bun.
#[cfg(windows)]
fn cleanup_helpers(dir: &Path) -> bool {
    let Ok(exe) = std::env::current_exe() else {
        return true;
    };
    let Some(bin) = exe.parent() else { return true };
    if exe
        .file_name()
        .is_none_or(|n| n != "wrongstack-session-host.exe")
        || bin.parent() != Some(dir.join("hosts").as_path())
        || bin
            .file_name()
            .and_then(|n| n.to_str())
            .and_then(|s| uuid::Uuid::parse_str(s).ok())
            .is_none()
    {
        return true;
    }
    let image = bin.join(crate::host::ENGINE_FILE_NAME);
    !image.is_file() || crate::windows_process::stop_image(&image).is_ok()
}

#[cfg(not(windows))]
fn cleanup_helpers(_dir: &Path) -> bool {
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_unused_host_ends_only_after_an_unbroken_grace_time() {
        let start = Instant::now();
        let mut unused = Unused::default();
        assert!(!unused.due(true, start));
        assert!(!unused.due(true, start + UNUSED_EXIT - POLL));
        assert!(
            !unused.due(false, start + UNUSED_EXIT),
            "a terminal is live"
        );
        assert!(!unused.due(true, start + UNUSED_EXIT + POLL), "starts over");
        assert!(unused.due(true, start + UNUSED_EXIT * 2 + POLL));
    }

    #[test]
    fn startup_waits_for_exclusive_shutdown_then_holds_a_shared_lease() {
        let dir = std::env::temp_dir().join(format!("desktop-lease-{}", uuid::Uuid::new_v4()));
        attach(&dir).unwrap().unlock().unwrap();
        let shutdown = detached(&dir).unwrap().unwrap();
        let mut waits = 0;
        let lease = attach_with_wait(&dir, Duration::from_secs(15), |delay| {
            assert_eq!(delay, Duration::from_millis(50));
            // Force a second contention check, then unlock explicitly rather than
            // relying on Windows to release a closed handle's lock immediately.
            waits += 1;
            match waits {
                1 => (),
                2 => shutdown.unlock().unwrap(),
                _ => thread::sleep(delay),
            }
        })
        .unwrap();
        assert!(waits >= 2, "must retry while shutdown holds the lock");
        drop(shutdown);
        assert!(detached(&dir).unwrap().is_none());
        let second = attach(&dir).unwrap();
        drop((lease, second));
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn startup_timeout_preserves_the_exclusive_shutdown_lease() {
        let dir = std::env::temp_dir().join(format!("desktop-lease-{}", uuid::Uuid::new_v4()));
        drop(attach(&dir).unwrap());
        let shutdown = detached(&dir).unwrap().unwrap();
        let error =
            attach_with_wait(&dir, Duration::ZERO, |_| panic!("deadline passed")).unwrap_err();
        assert_eq!(error.kind(), std::io::ErrorKind::TimedOut);
        assert!(error
            .to_string()
            .contains("previous desktop engine shutdown"));
        assert!(detached(&dir).unwrap().is_none());
        drop(shutdown);
        drop(attach(&dir).unwrap());
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn only_the_last_desktop_releases_the_host_and_other_profiles_are_independent() {
        let dir = std::env::temp_dir().join(format!("desktop-lease-{}", uuid::Uuid::new_v4()));
        let host = HostState::new(&dir).unwrap();
        assert!(host.may_warm_spare(), "standalone host");
        let first = attach(&dir).unwrap();
        let second = attach(&dir).unwrap();
        let other = attach(&dir.join("other")).unwrap();
        drop(first);
        assert!(host.may_warm_spare(), "one desktop remains");
        drop(second);
        assert!(!host.may_warm_spare(), "last desktop exited");
        {
            let _probe = host.desktop_probe.lock().unwrap();
            let _lease = detached(&dir).unwrap().unwrap();
            assert!(!host.may_warm_spare(), "the watcher is not a desktop");
        }
        let reopened = attach(&dir).unwrap();
        assert!(host.may_warm_spare(), "desktop reopened");
        drop(reopened);
        drop(other);
        drop(host);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
