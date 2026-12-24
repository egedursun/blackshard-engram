import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "./index.css";
import App from "./App";
import { platform } from "@/lib/platform";
import { isRemote } from "@/lib/preview-flag";
import { TitleTips } from "@/components/ui/title-tips";
import { releaseStuckModals } from "@/lib/modal-guard";

document.documentElement.dataset.platform = isRemote ? "phone" : platform;
if ("__TAURI_INTERNALS__" in window) document.documentElement.dataset.shell = "desktop";
releaseStuckModals();

const root = document.getElementById("root");
if (!root) throw new Error("Root element #root not found.");

createRoot(root).render(
  <StrictMode>
    <App />
    <TitleTips />
  </StrictMode>,
);
