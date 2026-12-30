import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { TakeFlow } from "@takeflow/react";
createRoot(document.getElementById("app")).render(
  <StrictMode>
    <TakeFlow />
  </StrictMode>,
);
