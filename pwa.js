
if ("serviceWorker" in navigator) {
  window.addEventListener("load", async () => {
    try {
      const registration =
        await navigator.serviceWorker.register(
          "./service-worker.js",
          { scope: "./" }
        );

      console.log("PWA Ready");

      registration.update().catch(() => {});

    } catch (error) {
      console.log("PWA Error:", error);
    }
  });
}
