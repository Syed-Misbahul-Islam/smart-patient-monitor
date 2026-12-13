import { createMemoryStore } from "./memory/index.js";

/** Pick the store from configuration. Firestore is imported lazily so tests never load firebase-admin. */
export async function createStore(config) {
  if (config.dataStore === "firestore") {
    const { createFirestoreStore } = await import("./firestore/index.js");
    return createFirestoreStore(config);
  }
  return createMemoryStore();
}

export { createMemoryStore };
