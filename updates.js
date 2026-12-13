// A release file proves possession locally. Never send a file, fingerprint,
// access code or browser key to the publisher. Request the same index for all
// users of a platform. Build IDs are for the update notice only.
const updateAccess = (() => {
  const encoder = new TextEncoder();
  const scope = platform => "Rift Coach update v1/" + platform + "/";
  const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");

  async function fromFile(platform, file) {
    const blob = new Blob([encoder.encode(scope(platform)), file]);
    const proof = new Uint8Array(await crypto.subtle.digest("SHA-512", await blob.arrayBuffer()));
    try {
      const key = await crypto.subtle.importKey("raw", proof.subarray(0, 32), "AES-GCM", false, ["unwrapKey"]);
      return { id: hex(proof.subarray(32, 48)), key };
    } finally {
      proof.fill(0);
    }
  }

  async function unlock(platform, hash, grant, signal) {
    if (!grant) return null;
    const response = await fetch("downloads/" + platform + "-updates.json?v=" + hash,
      { cache: "no-store", redirect: "error", credentials: "omit", signal });
    if (!response.ok) throw new Error("Update index unavailable");
    const index = await response.json();
    if (index.version !== 1 || index.platform !== platform || index.sha256 !== hash || !index.grants) {
      throw new Error("Update index mismatch");
    }
    const ticket = index.grants[grant.id];
    if (!ticket) return null;
    const bytes = Uint8Array.from(atob(ticket), c => c.charCodeAt(0));
    if (bytes.length !== 60) throw new Error("Invalid update ticket");
    return crypto.subtle.unwrapKey("raw", bytes.subarray(12), grant.key, {
      name: "AES-GCM", iv: bytes.subarray(0, 12), additionalData: encoder.encode(scope(platform) + hash),
    }, "AES-GCM", false, ["decrypt"]);
  }

  // Keep only a non-extractable unwrap key and its lookup ID, scoped by OS.
  // A blocked/private store must never prevent a one-time download.
  function transact(write, operation, signal) {
    return new Promise((resolve, reject) => {
      let done = false;
      let tx;
      const request = indexedDB.open("rift-coach-release-access", 1);
      const timer = setTimeout(fail, 3500);
      function finish(value, failed) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        signal?.removeEventListener("abort", fail);
        if (failed) reject(new Error("Update storage unavailable"));
        else resolve(value);
      }
      function fail() {
        if (tx) {
          try { tx.abort(); } catch { /* It already finished. */ }
        }
        finish(null, true);
      }
      signal?.addEventListener("abort", fail, { once: true });
      if (signal?.aborted) fail();
      request.onblocked = request.onerror = fail;
      request.onupgradeneeded = () => request.result.createObjectStore("platforms");
      request.onsuccess = () => {
        const db = request.result;
        try {
          if (done) return;
          tx = db.transaction("platforms", write ? "readwrite" : "readonly");
          const action = operation(tx.objectStore("platforms"));
          tx.oncomplete = () => finish(action.result);
          tx.onabort = () => finish(null, true);
        } catch {
          fail();
        } finally {
          db.close();
        }
      };
    });
  }

  return {
    fromFile, unlock,
    read: platform => transact(false, store => store.get(platform)),
    remember: (platform, grant, signal) => transact(true, store => store.put(grant, platform), signal),
    forget: platform => transact(true, store => store.delete(platform)),
  };
})();
