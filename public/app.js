import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  getAnalytics,
  isSupported as isAnalyticsSupported,
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-analytics.js";
import {
  deleteToken,
  getMessaging,
  getToken,
  isSupported as isMessagingSupported,
  onMessage,
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-messaging.js";

const firebaseConfig = {
  apiKey: "AIzaSyCzjCHEYjYkwhntdCRqIj3KF8taD_YXliQ",
  authDomain: "social-media-9820a.firebaseapp.com",
  projectId: "social-media-9820a",
  storageBucket: "social-media-9820a.firebasestorage.app",
  messagingSenderId: "483952186455",
  appId: "1:483952186455:web:e9b75e36d4a79b88f8ff12",
  measurementId: "G-4MPFP3EZG2",
};

const DEFAULT_VAPID_KEY =
  "BGdibY_Ok-FhfcUJ9-vv0YYMxtJUQ6XrjNtKEQjXCPyiXrJNdDMbHGx2XtAnz_Bqfuk5idCKeFrp1qRK55k9UpQ";

const STORAGE_KEYS = {
  apiBase: "sm_notif_api_base",
  lang: "sm_notif_lang",
  jwt: "sm_notif_jwt",
  vapid: "sm_notif_vapid",
  fcmToken: "sm_notif_fcm_token",
};

const app = initializeApp(firebaseConfig);

isAnalyticsSupported()
  .then((ok) => {
    if (ok) {
      getAnalytics(app);
    }
  })
  .catch(() => undefined);

let messagingInstance = null;
let swRegistration = null;
let eventCounter = 0;

const el = (id) => document.getElementById(id);

const ui = {
  originBadge: el("originBadge"),
  permBadge: el("permBadge"),
  swBadge: el("swBadge"),
  authBadge: el("authBadge"),
  originWarning: el("originWarning"),
  vapidInput: el("vapidInput"),
  btnEnableFcm: el("btnEnableFcm"),
  btnCopyToken: el("btnCopyToken"),
  btnDeleteToken: el("btnDeleteToken"),
  btnSimulatePush: el("btnSimulatePush"),
  fcmTokenBox: el("fcmTokenBox"),
  showSystemOnForeground: el("showSystemOnForeground"),
  simTitle: el("simTitle"),
  simBody: el("simBody"),
  apiBaseInput: el("apiBaseInput"),
  langSelect: el("langSelect"),
  loginEmail: el("loginEmail"),
  loginPassword: el("loginPassword"),
  btnLogin: el("btnLogin"),
  btnCheckMe: el("btnCheckMe"),
  btnClearJwt: el("btnClearJwt"),
  jwtInput: el("jwtInput"),
  apiMethod: el("apiMethod"),
  apiPath: el("apiPath"),
  apiBody: el("apiBody"),
  btnSendApi: el("btnSendApi"),
  btnPresetRegisterToken: el("btnPresetRegisterToken"),
  btnPresetSendTest: el("btnPresetSendTest"),
  btnPresetListNotifs: el("btnPresetListNotifs"),
  btnPresetReadAll: el("btnPresetReadAll"),
  apiResponseBox: el("apiResponseBox"),
  feedList: el("feedList"),
  feedCount: el("feedCount"),
  btnClearFeed: el("btnClearFeed"),
  toastStack: el("toastStack"),
};

const showToast = (message, kind = "info") => {
  const node = document.createElement("div");
  node.className = `toast ${kind}`;
  node.textContent = message;
  ui.toastStack.appendChild(node);

  setTimeout(() => {
    node.remove();
  }, 4200);
};

const setBadge = (badgeEl, label, status) => {
  badgeEl.textContent = label;
  badgeEl.className = `badge ${status}`;
};

const refreshPermissionBadge = () => {
  if (!("Notification" in window)) {
    setBadge(ui.permBadge, "Notifications: Unsupported", "err");
    return;
  }

  const perm = Notification.permission;
  if (perm === "granted") {
    setBadge(ui.permBadge, "Permission: Granted", "ok");
  } else if (perm === "denied") {
    setBadge(ui.permBadge, "Permission: Blocked", "err");
  } else {
    setBadge(ui.permBadge, "Permission: Default", "warn");
  }
};

const appendFeedItem = ({ source, title, body, payload }) => {
  const empty = ui.feedList.querySelector(".empty-state");
  if (empty) {
    empty.remove();
  }

  eventCounter += 1;
  ui.feedCount.textContent = `${eventCounter} event${eventCounter === 1 ? "" : "s"}`;

  const card = document.createElement("div");
  const variant =
    source === "fcm-background"
      ? "bg-push"
      : source === "simulated"
        ? "local-sim"
        : source === "backend-api"
          ? "api-item"
          : "";

  card.className = `notif-item ${variant}`.trim();

  const top = document.createElement("div");
  top.className = "notif-top";

  const tag = document.createElement("span");
  tag.className = "notif-tag";
  tag.textContent = source;

  const time = document.createElement("span");
  time.className = "notif-time";
  time.textContent = new Date().toLocaleTimeString();

  top.append(tag, time);

  const heading = document.createElement("div");
  heading.className = "notif-title";
  heading.textContent = title || "Notification";

  const desc = document.createElement("p");
  desc.className = "notif-body";
  desc.textContent = body || "(no body text)";

  const details = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = "Inspect payload JSON";
  const pre = document.createElement("pre");
  pre.className = "payload";
  pre.textContent = JSON.stringify(payload ?? {}, null, 2);
  details.append(summary, pre);

  card.append(top, heading, desc, details);
  ui.feedList.prepend(card);
};

const ensureServiceWorker = async () => {
  if (!("serviceWorker" in navigator)) {
    throw new Error("Service Workers are not supported in this browser.");
  }

  if (swRegistration) {
    return swRegistration;
  }

  swRegistration = await navigator.serviceWorker.register(
    "/firebase-messaging-sw.js",
  );
  await navigator.serviceWorker.ready;
  setBadge(ui.swBadge, "Service Worker: Active", "ok");

  return swRegistration;
};

const initFirebaseMessaging = async () => {
  const isSecureOrigin =
    window.isSecureContext ||
    location.hostname === "localhost" ||
    location.hostname === "127.0.0.1";

  if (!isSecureOrigin || location.protocol === "file:") {
    setBadge(ui.originBadge, `Origin: ${location.protocol}`, "err");
    ui.originWarning.classList.remove("hidden");
    return;
  }

  setBadge(ui.originBadge, `Origin: ${location.host}`, "ok");
  refreshPermissionBadge();

  const supported = await isMessagingSupported().catch(() => false);
  if (!supported) {
    setBadge(ui.swBadge, "FCM: Browser Unsupported", "err");
    showToast("Firebase Messaging is not supported in this browser context.", "error");
    return;
  }

  messagingInstance = getMessaging(app);

  try {
    await ensureServiceWorker();
  } catch (err) {
    setBadge(ui.swBadge, "Service Worker: Failed", "err");
    console.error("SW registration error:", err);
  }

  onMessage(messagingInstance, async (payload) => {
    const title =
      payload.notification?.title ||
      payload.data?.title ||
      "Foreground Push Notification";
    const body =
      payload.notification?.body ||
      payload.data?.body ||
      "Received while app tab is in the foreground.";

    appendFeedItem({
      source: "fcm-foreground",
      title,
      body,
      payload,
    });
    showToast(`${title}: ${body}`, "success");

    if (
      ui.showSystemOnForeground.checked &&
      Notification.permission === "granted" &&
      swRegistration
    ) {
      await swRegistration
        .showNotification(title, {
          body,
          icon: payload.notification?.icon || "/favicon.ico",
          data: payload.data || {},
        })
        .catch(() => undefined);
    }
  });

  if (typeof BroadcastChannel !== "undefined") {
    const channel = new BroadcastChannel("social_media_fcm_channel");
    channel.onmessage = (event) => {
      const msg = event.data || {};
      const payload = msg.payload || {};
      appendFeedItem({
        source: msg.source || "fcm-background",
        title:
          payload.notification?.title ||
          payload.data?.title ||
          "Background Push Notification",
        body:
          payload.notification?.body ||
          payload.data?.body ||
          "Delivered via Service Worker.",
        payload,
      });
    };
  }

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("message", (event) => {
      if (event.data?.source === "notification-click") {
        appendFeedItem({
          source: "notification-click",
          title: "Notification Clicked",
          body: "User clicked a system push notification.",
          payload: event.data,
        });
      }
    });
  }
};

const requestFcmToken = async () => {
  if (!messagingInstance) {
    showToast(
      "Firebase Messaging is not initialized. Open via http://localhost:PORT.",
      "error",
    );
    return;
  }

  ui.btnEnableFcm.disabled = true;

  try {
    const permission = await Notification.requestPermission();
    refreshPermissionBadge();

    if (permission !== "granted") {
      showToast("Notification permission was not granted.", "error");
      return;
    }

    const registration = await ensureServiceWorker();
    const vapidKey = ui.vapidInput.value.trim() || DEFAULT_VAPID_KEY;
    ui.vapidInput.value = vapidKey;
    localStorage.setItem(STORAGE_KEYS.vapid, vapidKey);

    const tokenOptions = {
      serviceWorkerRegistration: registration,
      ...(vapidKey ? { vapidKey } : {}),
    };

    const currentToken = await getToken(messagingInstance, tokenOptions);

    if (!currentToken) {
      ui.fcmTokenBox.textContent = "No registration token returned.";
      showToast("FCM returned an empty token.", "error");
      return;
    }

    localStorage.setItem(STORAGE_KEYS.fcmToken, currentToken);
    ui.fcmTokenBox.textContent = currentToken;
    ui.btnCopyToken.disabled = false;
    ui.btnDeleteToken.disabled = false;

    showToast("FCM device token generated!", "success");
  } catch (error) {
    console.error("FCM token error:", error);
    const message = error instanceof Error ? error.message : String(error);
    ui.fcmTokenBox.textContent = `Error: ${message}`;
    showToast(message, "error");
  } finally {
    ui.btnEnableFcm.disabled = false;
  }
};

const revokeFcmToken = async () => {
  if (!messagingInstance) {
    return;
  }

  try {
    await deleteToken(messagingInstance);
    localStorage.removeItem(STORAGE_KEYS.fcmToken);
    ui.fcmTokenBox.textContent =
      "Token revoked. Click 'Enable Push & Get FCM Token' to generate a fresh one.";
    ui.btnCopyToken.disabled = true;
    ui.btnDeleteToken.disabled = true;
    showToast("FCM token revoked.", "info");
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    showToast(message, "error");
  }
};

const simulateLocalPush = async () => {
  const title = ui.simTitle.value.trim() || "New like on your post";
  const body =
    ui.simBody.value.trim() || "@ahmed liked your post: 'Hello Firebase!'";

  const mockPayload = {
    notification: { title, body },
    data: {
      type: "POST_LIKE",
      postId: "65f123456789abcdef012345",
      simulatedAt: new Date().toISOString(),
    },
  };

  appendFeedItem({
    source: "simulated",
    title,
    body,
    payload: mockPayload,
  });

  if ("Notification" in window) {
    if (Notification.permission === "default") {
      await Notification.requestPermission();
      refreshPermissionBadge();
    }

    if (Notification.permission === "granted") {
      if (swRegistration) {
        await swRegistration.showNotification(title, {
          body,
          data: mockPayload.data,
        });
      } else {
        new Notification(title, { body });
      }
    }
  }

  showToast("Simulated notification dispatched!", "success");
};

const getApiBase = () => {
  const value = ui.apiBaseInput.value.trim().replace(/\/+$/, "");
  localStorage.setItem(STORAGE_KEYS.apiBase, value);
  return value;
};

const callBackend = async (method, path, bodyObj) => {
  const base = getApiBase();
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = `${base}${normalizedPath}`;
  const token = ui.jwtInput.value.trim();
  const lang = ui.langSelect.value;

  localStorage.setItem(STORAGE_KEYS.lang, lang);
  if (token) {
    localStorage.setItem(STORAGE_KEYS.jwt, token);
  }

  const headers = {
    Accept: "application/json",
    "Accept-Language": lang,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(bodyObj !== undefined ? { "Content-Type": "application/json" } : {}),
  };

  const response = await fetch(url, {
    method,
    headers,
    ...(bodyObj !== undefined ? { body: JSON.stringify(bodyObj) } : {}),
  });

  const text = await response.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }

  return { ok: response.ok, status: response.status, data: json };
};

const checkAuthenticatedUser = async () => {
  const token = ui.jwtInput.value.trim();
  if (!token) {
    setBadge(ui.authBadge, "API Auth: Guest", "warn");
    return;
  }

  try {
    const res = await callBackend("GET", "/user/me");
    ui.apiResponseBox.textContent = JSON.stringify(res, null, 2);

    if (res.ok) {
      const user = res.data?.data?.user || res.data?.data || {};
      const handle = user.username ? `@${user.username}` : user.email || "Authenticated";
      setBadge(ui.authBadge, `API Auth: ${handle}`, "ok");
    } else {
      setBadge(ui.authBadge, `API Auth: ${res.status}`, "err");
    }
  } catch (error) {
    setBadge(ui.authBadge, "API Unreachable", "err");
    ui.apiResponseBox.textContent = String(error);
  }
};

const handleLogin = async () => {
  const email = ui.loginEmail.value.trim();
  const password = ui.loginPassword.value;

  if (!email || !password) {
    showToast("Enter email and password first.", "error");
    return;
  }

  ui.btnLogin.disabled = true;

  try {
    const res = await callBackend("POST", "/auth/login", { email, password });
    ui.apiResponseBox.textContent = JSON.stringify(res, null, 2);

    const accessToken =
      res.data?.data?.accessToken || res.data?.accessToken || "";

    if (res.ok && accessToken) {
      ui.jwtInput.value = accessToken;
      localStorage.setItem(STORAGE_KEYS.jwt, accessToken);
      showToast("Logged in & saved access token!", "success");
      await checkAuthenticatedUser();
    } else {
      showToast(res.data?.message || `Login failed (${res.status})`, "error");
    }
  } catch (error) {
    showToast(error instanceof Error ? error.message : String(error), "error");
  } finally {
    ui.btnLogin.disabled = false;
  }
};

const runCustomApiRequest = async () => {
  const method = ui.apiMethod.value;
  const path = ui.apiPath.value.trim() || "/notification";
  const rawBody = ui.apiBody.value.trim();

  let parsedBody;
  if (method !== "GET" && method !== "DELETE" && rawBody) {
    try {
      parsedBody = JSON.parse(rawBody);
    } catch {
      showToast("Request body is not valid JSON.", "error");
      return;
    }
  } else if (method === "DELETE" && rawBody) {
    try {
      parsedBody = JSON.parse(rawBody);
    } catch {
      showToast("Request body is not valid JSON.", "error");
      return;
    }
  }

  ui.btnSendApi.disabled = true;

  try {
    const res = await callBackend(method, path, parsedBody);
    ui.apiResponseBox.textContent = JSON.stringify(res, null, 2);

    const items =
      res.data?.data?.items ||
      res.data?.data?.notifications ||
      (Array.isArray(res.data?.data) ? res.data.data : null);

    if (res.ok && Array.isArray(items) && path.includes("notification")) {
      for (const item of items) {
        appendFeedItem({
          source: "backend-api",
          title: item.title || item.type || "Backend Notification",
          body: item.body || item.message || item.content || JSON.stringify(item),
          payload: item,
        });
      }
    }

    showToast(
      `${method} ${path} -> HTTP ${res.status}`,
      res.ok ? "success" : "error",
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    ui.apiResponseBox.textContent = `Network Error: ${message}`;
    showToast(message, "error");
  } finally {
    ui.btnSendApi.disabled = false;
  }
};

const hydrateSavedSettings = () => {
  const defaultOrigin =
    location.protocol.startsWith("http") && location.port === "3000"
      ? location.origin
      : "http://localhost:3000";

  ui.apiBaseInput.value =
    localStorage.getItem(STORAGE_KEYS.apiBase) || defaultOrigin;
  ui.langSelect.value = localStorage.getItem(STORAGE_KEYS.lang) || "en";
  ui.jwtInput.value = localStorage.getItem(STORAGE_KEYS.jwt) || "";
  ui.vapidInput.value =
    localStorage.getItem(STORAGE_KEYS.vapid) || DEFAULT_VAPID_KEY;

  const cachedFcmToken = localStorage.getItem(STORAGE_KEYS.fcmToken);
  if (cachedFcmToken) {
    ui.fcmTokenBox.textContent = cachedFcmToken;
    ui.btnCopyToken.disabled = false;
    ui.btnDeleteToken.disabled = false;
  }
};

const bindEvents = () => {
  ui.btnEnableFcm.addEventListener("click", requestFcmToken);

  ui.btnCopyToken.addEventListener("click", async () => {
    const token = localStorage.getItem(STORAGE_KEYS.fcmToken) || "";
    if (!token) {
      return;
    }

    await navigator.clipboard.writeText(token);
    showToast("FCM token copied to clipboard!", "success");
  });

  ui.btnDeleteToken.addEventListener("click", revokeFcmToken);
  ui.btnSimulatePush.addEventListener("click", simulateLocalPush);

  ui.btnLogin.addEventListener("click", handleLogin);
  ui.btnCheckMe.addEventListener("click", checkAuthenticatedUser);

  ui.btnClearJwt.addEventListener("click", () => {
    ui.jwtInput.value = "";
    localStorage.removeItem(STORAGE_KEYS.jwt);
    setBadge(ui.authBadge, "API Auth: Guest", "warn");
    showToast("Cleared saved JWT.", "info");
  });

  ui.btnPresetRegisterToken.addEventListener("click", () => {
    const fcmToken =
      localStorage.getItem(STORAGE_KEYS.fcmToken) || "<generate-fcm-token-first>";
    ui.apiMethod.value = "POST";
    ui.apiPath.value = "/notification/token";
    ui.apiBody.value = JSON.stringify(
      { fcmToken, platform: "web" },
      null,
      2,
    );
  });

  ui.btnPresetSendTest?.addEventListener("click", () => {
    const fcmToken = localStorage.getItem(STORAGE_KEYS.fcmToken) || undefined;
    ui.apiMethod.value = "POST";
    ui.apiPath.value = "/notification/test";
    ui.apiBody.value = JSON.stringify(
      {
        title: "Real Firebase Admin Push!",
        body: "Sent from Express backend via Firebase Admin SDK",
        ...(fcmToken ? { fcmToken } : {}),
      },
      null,
      2,
    );
  });

  ui.btnPresetListNotifs.addEventListener("click", () => {
    ui.apiMethod.value = "GET";
    ui.apiPath.value = "/notification?page=1&limit=10";
    ui.apiBody.value = "";
  });

  ui.btnPresetReadAll.addEventListener("click", () => {
    ui.apiMethod.value = "PATCH";
    ui.apiPath.value = "/notification/read-all";
    ui.apiBody.value = "{}";
  });

  ui.btnSendApi.addEventListener("click", runCustomApiRequest);

  ui.btnClearFeed.addEventListener("click", () => {
    eventCounter = 0;
    ui.feedCount.textContent = "0 events";
    ui.feedList.innerHTML =
      '<div class="empty-state">Waiting for push or API notifications...</div>';
  });
};

hydrateSavedSettings();
bindEvents();
void initFirebaseMessaging();
if (ui.jwtInput.value.trim()) {
  void checkAuthenticatedUser();
}
