// Routing: /admin, /signup, /open, /t/<tenant>, and / (this screen's dashboard, else the default).

import { h, clear, api } from "./core.js";
import { Board } from "./board.js";
import { pinScreen, landing, signup } from "./auth.js";
import { adminApp } from "./admin.js";

const root = document.getElementById("app");

async function start() {
  const path = location.pathname.replace(/\/+$/, "") || "/";
  if (path === "/admin") return adminApp(root);

  let config;
  try {
    config = await api("/api/config");
  } catch (e) {
    return fatal(e.message, true);
  }
  if (path === "/signup") return signup(root, config);
  if (path === "/open") return landing(root, config);

  const m = path.match(/^\/t\/([a-z0-9-]+)$/);
  const wanted = m ? m[1] : null;
  if (path !== "/" && !wanted) return landing(root, config, "There's no page at that address.");

  // What is this screen signed in to?
  let session = null;
  try {
    session = await api("/api/session");
  } catch (e) {
    if (e.status !== 401) return fatal(e.message, true);
  }

  if (session && (!wanted || session.tenant.id === wanted)) return showBoard(config, session, wanted);

  const tenantId = wanted || config.defaultTenant;
  let tenant;
  try {
    tenant = await api("/api/tenants/" + tenantId);
  } catch (e) {
    if (e.status === 404) return landing(root, config, wanted ? "There's no dashboard at /t/" + wanted + "." : null);
    return fatal(e.message, true);
  }
  pinScreen(root, tenant, config, start);
}

async function showBoard(config, session, wanted) {
  const board = new Board(root, {
    config,
    session,
    onSignedOut: () => start(),
  });
  try {
    await board.open();
  } catch (e) {
    if (e.status === 401) return start();
    fatal(e.message, true);
  }
}

/** A failure we can't render around; screens retry on their own. */
function fatal(message, retry) {
  clear(root).appendChild(h("div", { class: "center-page" }, h("div", { class: "panel" }, h("h1", { text: "Can't open the dashboard" }), h("p", { class: "form-error", text: message }), retry ? h("p", { class: "muted", text: "Trying again in 30 seconds…" }) : null)));
  if (retry) setTimeout(start, 30000);
}

start();
