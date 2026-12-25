import React from "react";
import ReactDOM from "react-dom/client";
import { HashRouter } from "react-router-dom";
import App from "./App";

/* ✅ CHESSGROUND (LOCKED – DO NOT CHANGE) */
import "./styles/chessground.base.css";
import "./styles/chessground.brown.css";
import "./styles/chessground.cburnett.css";

/* ✅ APP STYLES */
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <HashRouter>
      <App />
    </HashRouter>
  </React.StrictMode>
);
