/** Nothing persists until the user selects Save on this device. */
const openDb = () =>
  new Promise((resolve, reject) => {
    const req = indexedDB.open("loopquench-local", 1);
    req.onupgradeneeded = () =>
      req.result.createObjectStore("runs", { keyPath: "id" });
    req.onblocked = () => reject(new Error("Storage blocked"));
    req.onerror = () => reject(req.error);
    req.onsuccess = () => resolve(req.result);
  });
async function transaction(mode, operation) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction("runs", mode);
      const req = operation(tx.objectStore("runs"));
      tx.oncomplete = () => resolve(req.result);
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
export const load = () => transaction("readonly", (store) => store.getAll());
export const save = (data) =>
  transaction("readwrite", (store) => store.put(data));
export const remove = (id) =>
  transaction("readwrite", (store) => store.delete(id));
export async function identifier(text) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(bytes)]
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("");
}
