import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { listenInstall } from "./lib/install";
import "./styles/v60.css";
import "./styles/app.css";
import "./styles/themes.css";

// Installation de l'app : on garde la proposition du navigateur pour l'afficher sur un bouton.
listenInstall();

// Service worker : app installable, ouverture rapide et hors ligne, cache des images (voir public/sw.js).
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => { navigator.serviceWorker.register("/sw.js").catch(() => undefined); });
}

// Anciennes adresses en #/page (liens partagés, favoris) : converties en /page.
if (location.hash.startsWith("#/")) {
  const rest = location.hash.slice(2).replace(/^home\/?$/, "");
  history.replaceState(null, "", "/" + rest + location.search);
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
