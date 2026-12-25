/* eslint-disable no-undef */
importScripts("https://www.gstatic.com/firebasejs/13.5.1/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/13.5.1/firebase-messaging-compat.js");

const firebaseConfig = {
  apiKey: "AIzaSyCzjCHEYjYkwhntdCRqIj3KF8taD_YXliQ",
  authDomain: "social-media-9820a.firebaseapp.com",
  projectId: "social-media-9820a",
  storageBucket: "social-media-9820a.firebasestorage.app",
  messagingSenderId: "483952186455",
  appId: "1:483952186455:web:e9b75e36d4a79b88f8ff12",
  measurementId: "G-4MPFP3EZG2",
};

firebase.initializeApp(firebaseConfig);

const messaging = firebase.messaging();
const broadcast =
  typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("social_media_fcm_channel")
    : null;

messaging.onBackgroundMessage((payload) => {
  if (broadcast) {
    broadcast.postMessage({
      source: "fcm-background",
      receivedAt: new Date().toISOString(),
      payload,
    });
  }

  // If payload already carries a `notification` object, the FCM SDK displays
  // the system notification automatically; for data-only messages, display it manually.
  if (!payload.notification) {
    const data = payload.data || {};
    const title = data.title || "New Notification";
    const options = {
      body: data.body || "You received a data push message.",
      icon: data.icon || "/favicon.ico",
      data,
    };

    self.registration.showNotification(title, options);
  }
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const targetUrl =
    (event.notification.data && event.notification.data.url) || "/";

  event.waitUntil(
    clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((windowClients) => {
        for (const client of windowClients) {
          if ("focus" in client) {
            client.postMessage({
              source: "notification-click",
              receivedAt: new Date().toISOString(),
              data: event.notification.data || {},
            });
            return client.focus();
          }
        }

        if (clients.openWindow) {
          return clients.openWindow(targetUrl);
        }

        return undefined;
      }),
  );
});
