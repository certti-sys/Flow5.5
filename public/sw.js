/**
 * Service worker do Flow: recebe Web Push e abre o destino no clique.
 *
 * Sem cache offline de propósito — a plataforma é autenticada e um precache de
 * HTML/JS serviria bundle velho depois de um deploy. Aqui o service worker só
 * existe para o push, que é o que o navegador exige.
 */

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch {
    payload = { body: event.data ? event.data.text() : "" };
  }

  const title = payload.title || "Flow";
  // Busca o manifesto para usar o ícone configurado no admin; mantém o
  // estático como fallback se a rede falhar.
  const wait = (async () => {
    let icon = "/icons/icon-192.png";
    try {
      const res = await fetch("/manifest.webmanifest", { cache: "no-store" });
      if (res.ok) {
        const manifest = await res.json();
        icon = manifest.icons?.find((i) => i.sizes === "192x192")?.src || icon;
      }
    } catch { /* fallback */ }
    await self.registration.showNotification(title, {
      body: payload.body || "",
      icon,
      badge: icon,
      // `tag` igual para o mesmo aviso: um aviso novo substitui o anterior do
      // mesmo id em vez de empilhar.
      tag: payload.tag || undefined,
      data: { url: payload.url || "/" },
      vibrate: [80, 40, 80],
    });
  })();
  event.waitUntil(wait);
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/", self.location.origin).href;

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const client of windows) {
        if (new URL(client.url).origin !== self.location.origin) continue;
        await client.focus();
        if ("navigate" in client) await client.navigate(target);
        return;
      }
      await self.clients.openWindow(target);
    })(),
  );
});
