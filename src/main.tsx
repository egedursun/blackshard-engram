import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "./index.css";
import App from "./App";
import { platform } from "@/lib/platform";
import { TitleTips } from "@/components/ui/title-tips";

document.documentElement.dataset.platform = platform;

const root = document.getElementById("root");
if (!root) throw new Error("Root element #root not found.");

createRoot(root).render(
  <StrictMode>
    <App />
    <TitleTips />
  </StrictMode>,
);
