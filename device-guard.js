import { db, doc, getDoc, setDoc, onSnapshot, collection, addDoc } from "./firebase.js";

const DEVICE_ID_KEY = "shankar_view_device_id_v1";
const OVERLAY_ID = "shankar-device-guard-overlay";

function getOrCreateDeviceId() {
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (id && id.length >= 12) return id;

    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      id = "dev_" + crypto.randomUUID().replace(/-/g, "");
    } else {
      id =
        "dev_" +
        Date.now().toString(36) +
        "_" +
        Math.random().toString(36).slice(2, 12);
    }

    localStorage.setItem(DEVICE_ID_KEY, id);
    return id;
  } catch {
    return "dev_fallback_" + Date.now().toString(36);
  }
}

function detectDeviceName() {
  const ua = navigator.userAgent || "";
  if (/android/i.test(ua)) return "Android Browser / PWA";
  if (/iphone|ipad|ipod/i.test(ua)) return "iPhone / Safari";
  if (/windows/i.test(ua)) return "Windows Browser";
  if (/mac/i.test(ua)) return "Mac Browser";
  return "Web Device";
}

function detectPlatform() {
  const isStandalone =
    window.matchMedia("(display-mode: standalone)").matches ||
    window.navigator.standalone === true;
  const base = navigator.platform || "Web";
  return isStandalone ? `${base} (PWA)` : base;
}

function currentPageName() {
  const parts = location.pathname.split("/").filter(Boolean);
  return parts.length ? parts[parts.length - 1] : "index.html";
}

function ensureOverlay() {
  let el = document.getElementById(OVERLAY_ID);
  if (el) return el;

  el = document.createElement("div");
  el.id = OVERLAY_ID;
  el.setAttribute("aria-live", "polite");
  el.style.cssText = [
    "position:fixed",
    "inset:0",
    "z-index:2147483647",
    "background:#f1f3f6",
    "color:#111827",
    "display:none",
    "align-items:center",
    "justify-content:center",
    "padding:20px",
    "font-family:Arial,sans-serif",
    "text-align:center"
  ].join(";");

  el.innerHTML = `
    <div style="max-width:400px;width:100%;background:#ffffff;border:1px solid #e5e7eb;border-radius:16px;padding:24px 20px;box-shadow:0 10px 30px rgba(0,0,0,0.12)">
      <div id="dgIcon" style="font-size:48px;margin-bottom:10px">🚫</div>
      <h2 id="dgTitle" style="margin:0 0 8px;font-size:20px">एक्सेस बंद है</h2>
      <p id="dgMsg" style="margin:0 0 14px;font-size:14px;color:#4b5563;line-height:1.5"></p>
      <div style="background:#f3f4f6;border-radius:8px;padding:8px 10px;font-family:monospace;font-size:12px;color:#1f2937;word-break:break-all;margin-bottom:14px" class="notranslate" translate="no">
        ID: <span id="dgId"></span>
      </div>
      <button id="dgReloadBtn" type="button" style="width:100%;padding:11px;border:0;border-radius:8px;background:#2563eb;color:#fff;font-size:14px;font-weight:bold;cursor:pointer">
        दोबारा जाँचें
      </button>
    </div>
  `;

  document.documentElement.appendChild(el);
  el.querySelector("#dgReloadBtn").addEventListener("click", () => {
    location.reload();
  });
  return el;
}

function showGuardState(status, deviceId, reason = "") {
  const overlay = ensureOverlay();
  const icon = overlay.querySelector("#dgIcon");
  const title = overlay.querySelector("#dgTitle");
  const msg = overlay.querySelector("#dgMsg");
  const idSpan = overlay.querySelector("#dgId");

  idSpan.textContent = deviceId;

  if (status === "blocked") {
    icon.textContent = "🚫";
    title.textContent = "यह डिवाइस Block है";
    msg.textContent = reason
      ? `कारण: ${reason}`
      : "Admin द्वारा इस डिवाइस पर एक्सेस बंद कर दिया गया है।";
    overlay.style.display = "flex";
    if (document.body) document.body.style.overflow = "hidden";
    return;
  }

  if (status === "pending") {
    icon.textContent = "⏳";
    title.textContent = "अनुमति का इंतज़ार (Pending)";
    msg.textContent =
      "नए डिवाइस के लिए Auto-Allow बंद है। Admin से Approve होने के बाद यह पेज खुलेगा।";
    overlay.style.display = "flex";
    if (document.body) document.body.style.overflow = "hidden";
    return;
  }

  overlay.style.display = "none";
  if (document.body) document.body.style.overflow = "";
}

async function initDeviceGuard() {
  const deviceId = getOrCreateDeviceId();
  const deviceRef = doc(db, "devices", deviceId);
  const policyRef = doc(db, "app_settings", "device_control");

  let autoAllow = true;
  try {
    const policySnap = await getDoc(policyRef);
    if (policySnap.exists()) {
      autoAllow = policySnap.data().autoAllow !== false;
    }
  } catch (err) {
    console.warn("Device policy read warning:", err);
  }

  const now = Date.now();
  const page = currentPageName();
  const platform = detectPlatform();

  try {
    const snap = await getDoc(deviceRef);
    if (!snap.exists()) {
      const initialStatus = autoAllow ? "active" : "pending";
      await setDoc(deviceRef, {
        deviceId,
        deviceName: detectDeviceName(),
        platform,
        status: initialStatus,
        registeredAt: now,
        lastSeen: now,
        lastPage: page,
        blockedAt: null,
        blockReason: ""
      });
    } else {
      await setDoc(
        deviceRef,
        { lastSeen: now, lastPage: page, platform },
        { merge: true }
      );
    }
  } catch (err) {
    console.warn("Device register/heartbeat warning:", err);
  }

  // पेज विज़िट हिस्ट्री (हर 60 सेकंड या पेज बदलने पर 1 रिकॉर्ड)
  const throttleKey = `shankar_last_visit_${deviceId}`;
  let shouldLogVisit = true;
  try {
    const prevRaw = sessionStorage.getItem(throttleKey);
    if (prevRaw) {
      const prev = JSON.parse(prevRaw);
      if (prev.page === page && now - Number(prev.ts || 0) < 60000) {
        shouldLogVisit = false;
      }
    }
  } catch {}

  if (shouldLogVisit) {
    try {
      await addDoc(collection(db, "devices", deviceId, "visits"), {
        deviceId,
        page,
        platform,
        visitedAt: now
      });
      sessionStorage.setItem(throttleKey, JSON.stringify({ page, ts: now }));
    } catch (err) {
      console.warn("Visit history write warning:", err);
    }
  }

  onSnapshot(
    deviceRef,
    (snap) => {
      if (!snap.exists()) {
        showGuardState(autoAllow ? "active" : "pending", deviceId);
        return;
      }
      const data = snap.data() || {};
      const status =
        data.status === "blocked" || data.status === "pending"
          ? data.status
          : "active";
      showGuardState(status, deviceId, data.blockReason || "");
    },
    (err) => {
      console.warn("Device guard listener error:", err);
    }
  );
}

initDeviceGuard();

export { getOrCreateDeviceId };
