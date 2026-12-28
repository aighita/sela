// Development-only watchdog. Deliberately independent of React and Convex.
(() => {
  const root = document.documentElement;
  root.dataset.selaScriptReady = "true";
  if (new URLSearchParams(window.location.search).get("debugSession") === "1") root.dataset.selaDebugSession = "true";
  const describe = () => {
    const output = document.getElementById("sela-startup-stage");
    if (!output) return;
    const stage = root.dataset.selaSessionStage;
    output.textContent = root.dataset.selaReactReady !== "true"
      ? "Browser JavaScript ran, but React has not mounted."
      : root.dataset.selaProviderReady !== "true"
        ? "React mounted, but the request/auth provider has not mounted."
        : stage === "browser" ? "The provider mounted; browser auth initialization is pending."
          : stage === "connection" ? "The provider mounted; the Convex WebSocket is disconnected."
            : stage === "profile" ? "Authentication is confirmed; the profile response is pending."
              : stage === "ready" ? "Session initialization completed."
                : "The provider mounted; Convex authentication confirmation is pending.";
  };
  describe();
  new MutationObserver(describe).observe(root, { attributes: true, attributeFilter: [
    "data-sela-react-ready", "data-sela-provider-ready", "data-sela-session-stage",
  ] });
})();
