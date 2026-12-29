import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource/ibm-plex-sans-thai/400.css";
import "@fontsource/ibm-plex-sans-thai/500.css";
import "@fontsource/ibm-plex-sans-thai/600.css";
import "@fontsource/ibm-plex-sans-thai/700.css";
import App from "./App";
import SyncProvider from "./sync/SyncProvider";
import { initAutoUpdater } from "./updater";
import "./styles.css";
import "./shell.css";

initAutoUpdater();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <SyncProvider>
      <App />
    </SyncProvider>
  </React.StrictMode>,
);
