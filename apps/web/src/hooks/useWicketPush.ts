import { useCallback, useEffect, useState } from 'react';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function useWicketPush(token: string | null) {
  const [serverEnabled, setServerEnabled] = useState(false);
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [subscribed, setSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);

  const browserSupported =
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window;

  useEffect(() => {
    fetch('/api/push/public-key')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.enabled && data?.publicKey) {
          setServerEnabled(true);
          setPublicKey(data.publicKey as string);
        }
      })
      .catch(() => {
        // push disabled
      });
  }, []);

  useEffect(() => {
    if (!browserSupported) return;
    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => setSubscribed(Boolean(sub)))
      .catch(() => {});
  }, [browserSupported]);

  const togglePush = useCallback(async () => {
    if (!browserSupported || !serverEnabled || !publicKey || !token) return;
    setBusy(true);
    setPushError(null);
    try {
      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();

      if (existing) {
        await fetch('/api/push/subscriptions', {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`
          },
          body: JSON.stringify({ endpoint: existing.endpoint })
        });
        await existing.unsubscribe();
        setSubscribed(false);
        return;
      }

      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setPushError('Notification permission was not granted.');
        return;
      }

      const keyBytes = urlBase64ToUint8Array(publicKey);
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: keyBytes.buffer as ArrayBuffer
      });
      const json = sub.toJSON();
      const res = await fetch('/api/push/subscriptions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          endpoint: sub.endpoint,
          keys: {
            p256dh: json.keys?.p256dh ?? '',
            auth: json.keys?.auth ?? ''
          }
        })
      });
      if (!res.ok) {
        throw new Error('Failed to save push subscription');
      }
      setSubscribed(true);
    } catch (err) {
      setPushError(err instanceof Error ? err.message : 'Unable to update push alerts');
    } finally {
      setBusy(false);
    }
  }, [browserSupported, publicKey, serverEnabled, token]);

  return {
    available: browserSupported && serverEnabled,
    subscribed,
    busy,
    pushError,
    togglePush
  };
}
