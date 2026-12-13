import { WebSocketServer, WebSocket } from "ws";
import { logger } from "../utils/logger.js";

/**
 * Normalizes bed identifier (e.g. "04", "bed_04", "4", "patient_001")
 */
export function normalizeBedId(bed) {
  if (!bed) return null;
  const s = String(bed).trim().toLowerCase();
  if (s === "all" || s === "*") return "all";
  if (s === "04" || s === "4" || s === "bed_04" || s === "bed-04" || s === "bed 04" || s === "dev_001" || s === "patient_001") {
    return "04";
  }
  if (s === "01" || s === "1" || s === "bed_01" || s === "bed-01" || s === "bed 01" || s === "dev_002" || s === "patient_002") {
    return "01";
  }
  if (s === "02" || s === "2" || s === "bed_02" || s === "bed-02" || s === "bed 02" || s === "dev_003" || s === "patient_003") {
    return "02";
  }
  if (s === "03" || s === "3" || s === "bed_03" || s === "bed-03" || s === "bed 03" || s === "dev_004" || s === "patient_004") {
    return "03";
  }
  return s;
}

/**
 * Maps bed identifier to patient ID
 */
export function bedToPatientId(bed) {
  const norm = normalizeBedId(bed);
  if (norm === "04") return "patient_001";
  if (norm === "01") return "patient_002";
  if (norm === "02") return "patient_003";
  if (norm === "03") return "patient_004";
  if (typeof bed === "string" && bed.startsWith("patient_")) return bed;
  return "patient_001";
}

/**
 * Maps patient ID to display bed ID
 */
export function patientToBedId(patientId) {
  if (!patientId) return "04";
  if (patientId === "patient_001") return "04";
  if (patientId === "patient_002") return "01";
  if (patientId === "patient_003") return "02";
  if (patientId === "patient_004") return "03";
  return "04";
}

/**
 * Native WebSocket Service for real-time PPG and vital signs streaming
 */
export function createWebSocketService({ store = null } = {}) {
  const wss = new WebSocketServer({ noServer: true });
  const clients = new Map(); // ws -> clientMetadata
  let clientIdCounter = 1;

  // Cache latest known vitals per bed for immediate delivery upon connection
  const latestVitalsCache = new Map();

  function matchesSubscription(clientBed, targetBed, targetPatient) {
    if (!clientBed || clientBed === "all") return true;
    const normClient = normalizeBedId(clientBed);
    const normTarget = normalizeBedId(targetBed);
    if (normClient === normTarget) return true;
    if (clientBed === targetPatient) return true;
    if (bedToPatientId(clientBed) === targetPatient) return true;
    return false;
  }

  function sendJson(ws, obj) {
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify(obj));
      } catch (err) {
        logger.error("websocket.send_error", { message: err.message });
      }
    }
  }

  wss.on("connection", async (ws, request) => {
    const id = `ws_${clientIdCounter++}`;
    const url = new URL(request.url, "http://localhost");
    const requestedBed = url.searchParams.get("bed") || "all";
    const normBed = normalizeBedId(requestedBed);

    const clientMeta = {
      id,
      ws,
      bed: requestedBed,
      normBed,
      isAlive: true,
      connectedAt: new Date().toISOString(),
    };
    clients.set(ws, clientMeta);

    logger.info("websocket.client_connected", {
      id,
      bed: requestedBed,
      activeClients: clients.size,
    });

    // 1. Send initial handshake confirmation
    sendJson(ws, {
      type: "connected",
      message: "Connected to Smart Patient Monitor WebSocket feed",
      clientId: id,
      bed: requestedBed,
      normBed,
      timestamp: new Date().toISOString(),
    });

    // 2. Immediately send latest cached vitals for this bed if available
    const cacheKey = normBed === "all" ? "04" : normBed;
    const cached = latestVitalsCache.get(cacheKey) || latestVitalsCache.get("04");
    if (cached) {
      sendJson(ws, cached);
    } else if (store?.patients) {
      // Attempt to load latest from store for patient_001
      try {
        const patientId = bedToPatientId(normBed);
        const p = await store.patients.get(patientId);
        if (p?.latest_live_summary || p?.latest_summary) {
          const s = p.latest_live_summary || p.latest_summary;
          const initialVitals = {
            type: "vitals",
            bedId: patientToBedId(patientId),
            patientId,
            hr: s.heart_rate_bpm ?? 72,
            spo2: s.spo2_percent ?? 98.5,
            rr: s.rr ?? 16,
            hrv: s.hrv ?? 45,
            temp: s.temperature_c ?? 36.8,
            sqi: s.sqi ?? 0.95,
            motion: { state: 1, label: "NO_MOTION", fall_event: false },
            contactQuality: s.attachment_quality ?? "good",
            ppgValid: Boolean(s.ppg_valid ?? true),
            timestamp: p.latest_live_measured_at || p.latest_measured_at || new Date().toISOString(),
          };
          sendJson(ws, initialVitals);
        }
      } catch (e) {
        // Safe fallback
      }
    }

    ws.on("pong", () => {
      const meta = clients.get(ws);
      if (meta) meta.isAlive = true;
    });

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.action === "subscribe" || msg.type === "subscribe") {
          const newBed = msg.bed || "all";
          clientMeta.bed = newBed;
          clientMeta.normBed = normalizeBedId(newBed);
          sendJson(ws, {
            type: "subscribed",
            bed: newBed,
            normBed: clientMeta.normBed,
            timestamp: new Date().toISOString(),
          });
          // Send latest cached vitals for new bed
          const freshCached = latestVitalsCache.get(clientMeta.normBed);
          if (freshCached) sendJson(ws, freshCached);
        } else if (msg.action === "ping" || msg.type === "ping") {
          sendJson(ws, { type: "pong", timestamp: new Date().toISOString() });
        }
      } catch (err) {
        // Ignore malformed text packets
      }
    });

    ws.on("close", () => {
      clients.delete(ws);
      logger.info("websocket.client_disconnected", { id, remainingClients: clients.size });
    });

    ws.on("error", (err) => {
      logger.warn("websocket.client_error", { id, error: err.message });
      clients.delete(ws);
    });
  });

  // Heartbeat ping-pong every 30 seconds
  const pingInterval = setInterval(() => {
    for (const [ws, meta] of clients.entries()) {
      if (!meta.isAlive) {
        try {
          ws.terminate();
        } catch {}
        clients.delete(ws);
        continue;
      }
      meta.isAlive = false;
      try {
        ws.ping();
      } catch {
        clients.delete(ws);
      }
    }
  }, 30_000);
  pingInterval.unref();

  return {
    wss,

    /**
     * Attach WebSocket upgrade handler to an HTTP server instance
     */
    attachToServer(httpServer) {
      httpServer.on("upgrade", (request, socket, head) => {
        try {
          const url = new URL(request.url, "http://localhost");
          if (url.pathname === "/ws" || url.pathname === "/ws/") {
            wss.handleUpgrade(request, socket, head, (ws) => {
              wss.emit("connection", ws, request);
            });
          }
        } catch (err) {
          socket.destroy();
        }
      });
    },

    /**
     * Broadcast live vitals to matching connected dashboards
     */
    broadcastVitals(payload) {
      const bedId = normalizeBedId(payload.bedId || payload.bed || "04");
      const patientId = payload.patientId || payload.patient_id || bedToPatientId(bedId);

      const message = {
        type: "vitals",
        bedId,
        patientId,
        hr: payload.hr ?? payload.heart_rate ?? payload.heart_rate_bpm ?? null,
        spo2: payload.spo2 ?? payload.spo2_percent ?? null,
        rr: payload.rr ?? payload.respiration_rate ?? 16,
        hrv: payload.hrv ?? 45,
        temp: payload.temp ?? payload.temperature_c ?? payload.temperature ?? 36.8,
        sqi: payload.sqi != null ? (payload.sqi > 1 ? payload.sqi / 100 : payload.sqi) : 0.95,
        motion: payload.motion || {
          state: 1,
          label: "NO_MOTION",
          fall_event: Boolean(payload.fall_detected || payload.fall_event),
        },
        contactQuality: payload.contactQuality || payload.attachment_quality || "good",
        ppgValid: payload.ppgValid !== undefined ? Boolean(payload.ppgValid) : true,
        fall_detected: Boolean(payload.fall_detected || payload.fall_event || payload.motion?.fall_event),
        readingId: payload.readingId || payload.reading_id || null,
        timestamp: payload.timestamp || payload.measured_at || new Date().toISOString(),
      };

      // Update cache
      latestVitalsCache.set(bedId, message);
      latestVitalsCache.set("all", message);

      // Broadcast to matching clients
      let delivered = 0;
      for (const [ws, meta] of clients.entries()) {
        if (matchesSubscription(meta.normBed, bedId, patientId)) {
          sendJson(ws, message);
          delivered++;
        }
      }
      return delivered;
    },

    /**
     * Broadcast raw/filtered waveform samples to connected dashboards
     */
    broadcastWaveform(payload) {
      const bedId = normalizeBedId(payload.bedId || payload.bed || "04");
      const patientId = payload.patientId || payload.patient_id || bedToPatientId(bedId);

      const message = {
        type: "waveform",
        bedId,
        patientId,
        sample_rate_hz: payload.sample_rate_hz || 50,
        raw_samples: payload.raw_samples || [],
        filtered_samples: payload.filtered_samples || [],
        timestamp: payload.timestamp || new Date().toISOString(),
      };

      let delivered = 0;
      for (const [ws, meta] of clients.entries()) {
        if (matchesSubscription(meta.normBed, bedId, patientId)) {
          sendJson(ws, message);
          delivered++;
        }
      }
      return delivered;
    },

    /**
     * Broadcast severity-graded alert to connected dashboards and nurse apps
     */
    broadcastAlert(alert) {
      const bedId = normalizeBedId(alert.bedId || alert.bed_id || "04");
      const patientId = alert.patient_id || alert.patientId || bedToPatientId(bedId);

      const message = {
        type: "alert",
        alert_id: alert.alert_id,
        bedId,
        patientId,
        severity: alert.severity || "warning",
        grade: (alert.grade || alert.severity || "MEDIUM").toUpperCase(),
        title: alert.title || "Patient Alert",
        message: alert.message || "Alert triggered",
        status: alert.status || "active",
        timestamp: alert.triggered_at || alert.created_at || new Date().toISOString(),
      };

      for (const [ws, meta] of clients.entries()) {
        if (matchesSubscription(meta.normBed, bedId, patientId)) {
          sendJson(ws, message);
        }
      }
    },

    /**
     * Broadcast alert state update (e.g. acknowledged or resolved)
     */
    broadcastAlertUpdate(alert) {
      const bedId = normalizeBedId(alert.bed_id || "04");
      const message = {
        type: "alert_update",
        alert_id: alert.alert_id,
        bedId,
        patientId: alert.patient_id,
        status: alert.status,
        acknowledged_by: alert.acknowledged_by || null,
        acknowledged_at: alert.acknowledged_at || null,
        resolved_by: alert.resolved_by || null,
        resolved_at: alert.resolved_at || null,
        timestamp: new Date().toISOString(),
      };

      for (const [ws] of clients.entries()) {
        sendJson(ws, message);
      }
    },

    getConnectedCount() {
      return clients.size;
    },

    close() {
      clearInterval(pingInterval);
      for (const [ws] of clients.entries()) {
        try {
          ws.close();
        } catch {}
      }
      wss.close();
    },
  };
}

