import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { ContainerInitializer } from "./eyeosee-container.gen";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ContainerInitializer fallback={<p>Loading container...</p>}>
      <App />
    </ContainerInitializer>
  </StrictMode>,
);
