import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "@/index.css";
import { TitleTips } from "@/components/ui/title-tips";
import { releaseStuckModals } from "@/lib/modal-guard";

import { Phone } from "./phone";
import { watchSafeArea } from "./safe-area";

document.documentElement.dataset.platform = "phone";
releaseStuckModals();
watchSafeArea();

const root = document.getElementById("root");
if (!root) throw new Error("Root element #root not found.");

createRoot(root).render(
  <StrictMode>
    <Phone />
    <TitleTips />
  </StrictMode>,
);
