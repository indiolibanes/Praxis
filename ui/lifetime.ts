const claimed = new WeakSet<Document>();

// Legacy modules install document listeners and cannot be evaluated twice.
export function mountOnce(host: HTMLElement, start: () => Promise<unknown>) {
  let active = true;
  let started = false;
  let reported = false;
  function late() {
    if (reported) return;
    reported = true;
    host.hidden = true;
    reportError(new Error('Legacy view completed after unmount'));
  }

  queueMicrotask(async () => {
    if (!active) return;
    if (claimed.has(host.ownerDocument)) {
      reportError(new Error('Legacy view already mounted in this document'));
      return;
    }
    claimed.add(host.ownerDocument);
    started = true;
    try {
      await start();
      if (!active) late();
    } catch (error) {
      reportError(error);
    }
  });
  return () => {
    active = false;
    if (!started) return;
    // Some modules start asynchronous work beyond the import promise.
    const observer = new MutationObserver(() => {
      observer.disconnect();
      late();
    });
    observer.observe(host, { childList: true, subtree: true, characterData: true });
  };
}
