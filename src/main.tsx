import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { isTauri } from "./lib/backend";
import { AppProvider } from "./state/AppContext";
import "./styles/tokens.css";
import "./styles/glass.css";
import "./styles/app.css";

// Inside Tauri the window is transparent so the Windows Mica backdrop shows through.
document.documentElement.classList.toggle("tauri", isTauri);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AppProvider>
      <App />
    </AppProvider>
  </StrictMode>,
);
