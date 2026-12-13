import fs from "node:fs";
import { applicationDefault, cert, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { getMessaging } from "firebase-admin/messaging";

/**
 * Firebase Admin SDK, server-side only. The service-account JSON is read from a path outside the
 * repository (see .gitignore: private/ and *serviceAccount*.json are never committed).
 */
let app;

export function getFirebaseApp(config) {
  if (app) return app;
  if (getApps().length) {
    app = getApps()[0];
    return app;
  }
  let credential;
  if (config.firebaseServiceAccountPath) {
    const json = JSON.parse(fs.readFileSync(config.firebaseServiceAccountPath, "utf8"));
    credential = cert(json);
  } else if (config.firebaseClientEmail && config.firebasePrivateKey) {
    credential = cert({
      projectId: config.firebaseProjectId ?? process.env.FIREBASE_PROJECT_ID,
      clientEmail: config.firebaseClientEmail,
      privateKey: config.firebasePrivateKey.replace(/\\n/g, "\n"),
    });
  } else if (!process.env.FIRESTORE_EMULATOR_HOST) {
    credential = applicationDefault();
  }
  app = initializeApp({ ...(credential ? { credential } : {}), projectId: config.firebaseProjectId ?? process.env.GCLOUD_PROJECT });
  return app;
}

export const firestore = (config) => {
  const db = getFirestore(getFirebaseApp(config));
  return db;
};
export const firebaseAuth = (config) => getAuth(getFirebaseApp(config));
export const firebaseMessaging = (config) => getMessaging(getFirebaseApp(config));
