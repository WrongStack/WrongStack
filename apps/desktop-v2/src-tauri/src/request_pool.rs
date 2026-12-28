//! Bounded connection threads for persistent loopback clients.
//!
//! Clients keep a few connections open and send sequential requests over each, so the
//! host must not pin a fixed pool of single-request workers to idle connections. One
//! thread per live connection keeps keep-alive working while bounding accepted clients;
//! once the cap is reached, new connects wait in the OS listen backlog.
use std::{
    net::TcpStream,
    sync::{Arc, Condvar, Mutex, PoisonError},
    thread,
};

const MAX_CONNECTIONS: usize = 64;
const CONNECTION_STACK_BYTES: usize = 256 * 1024;

struct Shared {
    live: Mutex<usize>,
    changed: Condvar,
    handler: Box<dyn Fn(TcpStream) + Send + Sync>,
}

/// One taken connection slot, given back on drop.
struct Slot<'a>(&'a Shared);

impl Drop for Slot<'_> {
    fn drop(&mut self) {
        *self.0.live.lock().unwrap_or_else(PoisonError::into_inner) -= 1;
        self.0.changed.notify_one();
    }
}

pub struct RequestPool {
    shared: Arc<Shared>,
}

impl RequestPool {
    pub fn new(handler: impl Fn(TcpStream) + Send + Sync + 'static) -> Self {
        Self {
            shared: Arc::new(Shared {
                live: Mutex::new(0),
                changed: Condvar::new(),
                handler: Box::new(handler),
            }),
        }
    }

    /// Runs `handler` on its own thread, waiting for a slot while the connection cap is
    /// reached. A failed thread spawn drops the stream without leaking its slot.
    pub fn submit(&self, stream: TcpStream) {
        {
            let mut live = self
                .shared
                .live
                .lock()
                .unwrap_or_else(PoisonError::into_inner);
            while *live >= MAX_CONNECTIONS {
                live = self
                    .shared
                    .changed
                    .wait(live)
                    .unwrap_or_else(PoisonError::into_inner);
            }
            *live += 1;
        }
        let shared = Arc::clone(&self.shared);
        let spawned = thread::Builder::new()
            .name("desktop-connection".into())
            .stack_size(CONNECTION_STACK_BYTES)
            .spawn(move || {
                // Released on unwind too: a panicking request must not use a slot up for good.
                let _slot = Slot(&shared);
                (shared.handler)(stream);
            });
        if spawned.is_err() {
            drop(Slot(&self.shared));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        net::TcpListener,
        sync::{
            atomic::{AtomicUsize, Ordering},
            mpsc::channel,
        },
        time::Duration,
    };

    fn pair(listener: &TcpListener) -> (TcpStream, TcpStream) {
        let address = listener.local_addr().unwrap();
        let client = TcpStream::connect(address).unwrap();
        let (server, _) = listener.accept().unwrap();
        (client, server)
    }

    #[test]
    fn bounds_live_connections_and_releases_each_slot_when_its_handler_returns() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let gate = Arc::new((Mutex::new(false), Condvar::new()));
        let active = Arc::new(AtomicUsize::new(0));
        let peak = Arc::new(AtomicUsize::new(0));
        let (started_tx, started) = channel();
        let (done_tx, done) = channel();
        let worker_gate = Arc::clone(&gate);
        let worker_active = Arc::clone(&active);
        let worker_peak = Arc::clone(&peak);
        let pool = Arc::new(RequestPool::new(move |_stream| {
            let current = worker_active.fetch_add(1, Ordering::SeqCst) + 1;
            worker_peak.fetch_max(current, Ordering::SeqCst);
            started_tx.send(()).unwrap();
            let (lock, signal) = &*worker_gate;
            let mut released = lock.lock().unwrap();
            while !*released {
                released = signal.wait(released).unwrap();
            }
            worker_active.fetch_sub(1, Ordering::SeqCst);
            done_tx.send(()).unwrap();
        }));
        let mut clients = Vec::new();
        for _ in 0..MAX_CONNECTIONS {
            let (client, server) = pair(&listener);
            clients.push(client);
            pool.submit(server);
            started.recv_timeout(Duration::from_secs(3)).unwrap();
        }
        assert_eq!(peak.load(Ordering::SeqCst), MAX_CONNECTIONS);

        let (extra_client, extra_server) = pair(&listener);
        clients.push(extra_client);
        let extra_pool = Arc::clone(&pool);
        let (submitted_tx, submitted) = channel();
        let submitter = thread::spawn(move || {
            extra_pool.submit(extra_server);
            submitted_tx.send(()).unwrap();
        });
        assert!(
            submitted.recv_timeout(Duration::from_millis(50)).is_err(),
            "a connection beyond the cap waits for a slot"
        );

        *gate.0.lock().unwrap() = true;
        gate.1.notify_all();
        for _ in 0..MAX_CONNECTIONS {
            done.recv_timeout(Duration::from_secs(3)).unwrap();
        }
        submitted.recv_timeout(Duration::from_secs(3)).unwrap();
        submitter.join().unwrap();
        done.recv_timeout(Duration::from_secs(3)).unwrap();
        assert_eq!(active.load(Ordering::SeqCst), 0);
        assert!(peak.load(Ordering::SeqCst) <= MAX_CONNECTIONS);
        drop(clients);
    }

    #[test]
    fn one_connection_serves_a_whole_handler_lifetime() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let (finished_tx, finished) = channel();
        let pool = RequestPool::new(move |_stream| {
            finished_tx.send(()).unwrap();
        });
        let (client, server) = pair(&listener);
        pool.submit(server);
        finished.recv_timeout(Duration::from_secs(3)).unwrap();
        drop(client);
    }

    #[test]
    fn a_handler_that_panics_gives_its_slot_back() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let panics = Arc::new(AtomicUsize::new(0));
        let remaining = Arc::clone(&panics);
        let (served_tx, served) = channel();
        let pool = Arc::new(RequestPool::new(move |_stream| {
            if remaining.load(Ordering::SeqCst) > 0 {
                remaining.fetch_sub(1, Ordering::SeqCst);
                panic!("handler failed");
            }
            served_tx.send(()).unwrap();
        }));
        let submit = || {
            let (client, server) = pair(&listener);
            let pool = Arc::clone(&pool);
            thread::spawn(move || pool.submit(server));
            client
        };
        let _first = submit();
        served.recv_timeout(Duration::from_secs(3)).unwrap();
        panics.store(MAX_CONNECTIONS, Ordering::SeqCst);
        let mut clients: Vec<_> = (0..MAX_CONNECTIONS).map(|_| submit()).collect();
        while panics.load(Ordering::SeqCst) > 0 {
            thread::yield_now();
        }
        clients.push(submit());
        let next = served.recv_timeout(Duration::from_secs(3));
        assert_eq!(next, Ok(()), "every slot was lost to a panic");
    }
}
