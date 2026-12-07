import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";
import "./styles.css";

const icon = document.createElement("link");
icon.rel = "icon";
icon.type = "image/svg+xml";
icon.href = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#3759be"/><rect x="13" y="18" width="38" height="33" rx="4" fill="white"/><path d="M13 28h38" stroke="#3759be" stroke-width="4"/><circle cx="25" cy="39" r="4" fill="#3759be"/></svg>')}`;
document.head.append(icon);

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>
);
