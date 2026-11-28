// Routing.
//   /              this screen's own dashboard if it has one (remembered in the browser), else the picker
//   /open          the picker: dashboards used on this screen, or type a dashboard's code
//   /t/<code>      a dashboard by its code (/<code> works too and is tidied to /t/<code>)
//   /signup        create a dashboard;  /admin  the administrator
// A screen keeps its dashboard: when its session ends, it goes back to that dashboard's PIN screen,
// so only the PIN is entered again, never the code.

import { h, clear, api, recentDashboards, rememberDashboard } from "./core.js";
import { Board } from "./board.js";
import { pinScreen, landing, signup } from "./auth.js";
import { adminApp } from "./admin.js";

const root = document.getElementById("app");
const RESERVED = ["admin", "api", "signup", "open", "t", "js", "assets", "static", "login", "logout", "www"];
let current = null;

function go(path) {
  if (location.pathname !== path) history.replaceState(null, "", path + location.search);
}

async function start() {
  if (current) {
    current.close();
    current = null;
  }
  let path = location.pathname.replace(/\/+$/, "") || "/";
  if (path === "/admin") return adminApp(root);

  let config;
  try {
    config = await api("/api/config");
  } catch (e) {
    return fatal(e.message, true);
  }
  if (path === "/signup") return signup(root, config);
  if (path === "/open") return landing(root, config);

  // /<code> is a shortcut for /t/<code>.
  const short = path.match(/^\/([a-z0-9][a-z0-9-]{1,30}[a-z0-9])$/);
  if (short && RESERVED.indexOf(short[1]) < 0) {
    go("/t/" + short[1]);
    path = "/t/" + short[1];
  }
  const m = path.match(/^\/t\/([a-z0-9-]+)$/);
  let wanted = m ? m[1] : null;
  if (path !== "/" && !wanted) return landing(root, config, "There's no page at that address.");

  // What is this screen signed in to?
  let session = null;
  try {
    session = await api("/api/session");
  } catch (e) {
    if (e.status !== 401) return fatal(e.message, true);
  }

  if (!wanted) {
    // "/": this screen's own dashboard, if it has one.
    if (session) wanted = session.tenant.id;
    else if (recentDashboards().length) wanted = recentDashboards()[0].id;
    else return landing(root, config);
    go("/t/" + wanted);
  }

  if (session && session.tenant.id === wanted) return showBoard(config, session);

  let tenant;
  try {
    tenant = await api("/api/tenants/" + wanted);
  } catch (e) {
    if (e.status === 404) return landing(root, config, "There's no dashboard with the code “" + wanted + "”.");
    return fatal(e.message, true);
  }
  pinScreen(root, tenant, config, () => {
    rememberDashboard(tenant);
    start();
  });
}

async function showBoard(config, session) {
  rememberDashboard(session.tenant);
  const board = new Board(root, {
    config,
    session,
    onSignedOut: () => start(),
  });
  current = board;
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
