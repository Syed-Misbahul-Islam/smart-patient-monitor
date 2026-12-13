/**
 * Seed SYNTHETIC demo data into Firestore (DATA_STORE=firestore).
 * Staff Firebase Auth accounts must be created separately; pass their UIDs so the user documents match:
 *   SEED_ADMIN_UID=... SEED_NURSE_UID=... SEED_DOCTOR_UID=... node scripts/seed-demo.js
 */
import { loadConfig } from "../src/config/environment.js";
import { createStore } from "../src/repositories/index.js";
import { createApp } from "../src/app.js";
import { seedDemo } from "../src/utils/demo-seed.js";

const config = loadConfig();
const store = await createStore(config);
if (store.kind === "memory") {
  console.error("DATA_STORE is memory: seeded data would vanish when this script exits. Set DATA_STORE=firestore.");
  process.exit(1);
}
const { services } = createApp({ config, store });
const res = await seedDemo({
  store,
  services,
  config,
  uids: { admin: process.env.SEED_ADMIN_UID, nurse: process.env.SEED_NURSE_UID, doctor: process.env.SEED_DOCTOR_UID },
});
console.log(res.log.join("\n"));
if (res.deviceAuthorization) {
  console.log("\nDevice credential (shown once — put it in the device provisioning step, never in source code):");
  console.log(`  Authorization: ${res.deviceAuthorization}\n`);
}
process.exit(0);
