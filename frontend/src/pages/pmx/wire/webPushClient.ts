/**
 * Client-side Web Push subscription & Service Worker helper for STAROX Wire (R1.1).
 */

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function isPushSupported(): boolean {
  return typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export function getPushPermission(): NotificationPermission | "unsupported" {
  if (!isPushSupported()) return "unsupported";
  return Notification.permission;
}

export async function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!isPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
    await navigator.serviceWorker.ready;
    return reg;
  } catch (err) {
    console.error("[WirePush] Service worker registration failed:", err);
    return null;
  }
}

export async function subscribeToPush(projectId: string): Promise<boolean> {
  if (!isPushSupported()) return false;
  try {
    const permission = await Notification.requestPermission();
    if (permission !== "granted") return false;

    const reg = await registerServiceWorker();
    if (!reg) return false;

    // Fetch VAPID public key from backend
    const token = await (window as any).Clerk?.session?.getToken?.();
    const res = await fetch("/api/pmx/wire/push/vapid-key", {
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
    const json = await res.json();
    if (!json.success || !json.data?.publicKey) return false;

    const applicationServerKey = urlBase64ToUint8Array(json.data.publicKey);

    // Existing subscription or create new
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: applicationServerKey as unknown as BufferSource,
      });
    }

    const subJson = sub.toJSON();
    if (!subJson.endpoint || !subJson.keys) return false;

    // Send subscription to backend
    const saveRes = await fetch(`/api/pmx/wire/projects/${projectId}/push/subscribe`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        endpoint: subJson.endpoint,
        keys: subJson.keys,
      }),
    });

    const saveJson = await saveRes.json();
    return Boolean(saveJson.success);
  } catch (err) {
    console.error("[WirePush] subscribeToPush error:", err);
    return false;
  }
}

export async function unsubscribeFromPush(projectId: string): Promise<boolean> {
  if (!isPushSupported()) return false;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      const endpoint = sub.endpoint;
      await sub.unsubscribe();

      const token = await (window as any).Clerk?.session?.getToken?.();
      await fetch(`/api/pmx/wire/projects/${projectId}/push/unsubscribe`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ endpoint }),
      });
    }
    return true;
  } catch (err) {
    console.error("[WirePush] unsubscribeFromPush error:", err);
    return false;
  }
}
