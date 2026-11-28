// The PIN screen (big keypad for touch screens and TV remotes), the landing page and sign-up.

import { h, clear, icon, iconButton, api, button, field, toast, recentDashboards, forgetDashboard } from "./core.js";

/** Ask for a tenant's PIN; resolves once signed in. */
export function pinScreen(root, tenant, config, onDone) {
  clear(root);
  document.documentElement.setAttribute("data-theme", "dark");
  document.title = tenant.name + " · PIN";
  let pin = "";
  let busy = false;
  const dots = h("div", { class: "pin-dots", "aria-hidden": "true" });
  const msg = h("div", { class: "pin-msg", role: "alert" });
  const draw = () => {
    clear(dots);
    for (let i = 0; i < Math.max(4, pin.length); i++) dots.appendChild(h("span", { class: i < pin.length ? "on" : "" }));
  };
  const submit = async () => {
    if (busy || pin.length < 4) return;
    busy = true;
    msg.textContent = "";
    try {
      await api("/api/login", { method: "POST", body: { tenant: tenant.id, pin } });
      document.removeEventListener("keydown", onKey);
      onDone();
    } catch (e) {
      msg.textContent = e.message;
      pin = "";
      draw();
      dots.classList.remove("shake");
      void dots.offsetWidth;
      dots.classList.add("shake");
    } finally {
      busy = false;
    }
  };
  const press = (k) => {
    if (k === "back") pin = pin.slice(0, -1);
    else if (k === "ok") return submit();
    else if (pin.length < 8) pin += k;
    draw();
  };
  const onKey = (e) => {
    if (/^\d$/.test(e.key)) press(e.key);
    else if (e.key === "Backspace") press("back");
    else if (e.key === "Enter" && pin.length >= 4) {
      e.preventDefault();
      press("ok");
    }
  };
  document.addEventListener("keydown", onKey);
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "back", "0", "ok"];
  const pad = h(
    "div",
    { class: "pin-pad" },
    keys.map((k) =>
      h(
        "button",
        { type: "button", class: "pin-key" + (k === "ok" ? " ok" : k === "back" ? " back" : ""), "aria-label": k === "back" ? "Delete" : k === "ok" ? "Open" : k, onclick: () => press(k) },
        k === "back" ? icon("left") : k === "ok" ? icon("check") : k
      )
    )
  );
  draw();
  root.appendChild(
    h(
      "div",
      { class: "pin-screen" },
      h("div", { class: "pin-box" }, h("div", { class: "pin-lock" }, icon("lock")), h("h1", { dir: "auto", text: tenant.name }), h("p", { class: "muted", text: "Enter the PIN to open this dashboard" }), h("p", { class: "pin-code", text: location.host + "/t/" + tenant.id }), dots, msg, pad),
      h("div", { class: "pin-foot" }, h("a", { href: "/open", text: "Switch dashboard" }), config.signup ? h("a", { href: "/signup", text: "Create your own dashboard" }) : null)
    )
  );
  setTimeout(() => pad.querySelector(".pin-key").focus(), 50);
}

/** The dashboard picker: dashboards opened on this screen, or any dashboard by its code. */
export function landing(root, config, message) {
  clear(root);
  document.documentElement.setAttribute("data-theme", "dark");
  document.title = "Home Dashboard";
  const input = h("input", { type: "text", placeholder: "e.g. home", autocapitalize: "off", autocomplete: "off", spellcheck: "false", "aria-label": "Dashboard code" });
  const open = (id) => {
    const code = String(id || "").trim().toLowerCase().replace(/^.*\/t\//, "").replace(/[^a-z0-9-]/g, "");
    if (code) location.href = "/t/" + encodeURIComponent(code);
  };
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") open(input.value);
  });
  const recent = recentDashboards();
  const list = h("div", { class: "recent-list" });
  const drawRecent = () => {
    clear(list);
    recentDashboards().forEach((d) => {
      list.appendChild(
        h(
          "div",
          { class: "recent-item" },
          h("button", { type: "button", class: "recent-open", onclick: () => open(d.id) }, h("strong", { dir: "auto", text: d.name }), h("span", { class: "muted", text: location.host + "/t/" + d.id })),
          iconButton("close", "Forget on this screen", () => {
            forgetDashboard(d.id);
            drawRecent();
          })
        )
      );
    });
    list.style.display = list.firstChild ? "" : "none";
  };
  drawRecent();
  root.appendChild(
    h(
      "div",
      { class: "center-page" },
      h(
        "div",
        { class: "panel" },
        h("h1", { text: "Home Dashboard" }),
        message ? h("p", { class: "form-error", text: message }) : null,
        recent.length ? h("h3", { class: "section-title", text: "On this screen" }) : null,
        list,
        h("h3", { class: "section-title", text: recent.length ? "Another dashboard" : "Open your dashboard" }),
        h("p", { class: "muted", text: "Type your dashboard's code (the part after /t/ in its address). This screen remembers it: next time it opens straight to your dashboard, asking only for the PIN." }),
        h("div", { class: "inline" }, h("span", { class: "prefix", text: location.host + "/t/" }), input, button("Open", () => open(input.value), "primary")),
        config.signup ? h("p", { class: "muted small-gap" }, "No dashboard yet? ", h("a", { href: "/signup", text: "Create one" }), ".") : null
      )
    )
  );
  if (!recent.length) input.focus();
}

export function signup(root, config) {
  clear(root);
  document.documentElement.setAttribute("data-theme", "dark");
  document.title = "Create a dashboard";
  if (!config.signup) {
    root.appendChild(h("div", { class: "center-page" }, h("div", { class: "panel" }, h("h1", { text: "Sign-up is closed" }), h("p", { class: "muted", text: "Ask the administrator to create a dashboard for you." }), h("a", { class: "btn", href: "/" }, "Back"))));
    return;
  }
  const name = h("input", { type: "text", maxlength: "60", placeholder: "The Smith family" });
  const id = h("input", { type: "text", maxlength: "32", placeholder: "smith-family", autocapitalize: "off", spellcheck: "false" });
  let idTouched = false;
  name.addEventListener("input", () => {
    if (!idTouched) id.value = name.value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32);
  });
  id.addEventListener("input", () => (idTouched = true));
  const pin = h("input", { type: "password", inputmode: "numeric", maxlength: "8", placeholder: "4–8 digits" });
  const pin2 = h("input", { type: "password", inputmode: "numeric", maxlength: "8", placeholder: "Again" });
  const mgr = h("input", { type: "password", autocomplete: "new-password", placeholder: "At least 8 characters" });
  const keys = {};
  Object.keys(config.sources).forEach((k) => (keys[k] = h("input", { type: "password", autocomplete: "off", placeholder: config.sources[k].keyHint + " (optional, add later in Settings)" })));
  const msg = h("div", { class: "form-error", role: "alert" });
  const create = async () => {
    msg.textContent = "";
    if (pin.value !== pin2.value) return (msg.textContent = "The two PINs differ.");
    const body = { name: name.value, id: id.value, pin: pin.value, managerCode: mgr.value, keys: {} };
    Object.keys(keys).forEach((k) => {
      if (keys[k].value.trim()) body.keys[k] = keys[k].value.trim();
    });
    try {
      await api("/api/signup", { method: "POST", body });
      toast("Dashboard created");
      location.href = "/t/" + body.id;
    } catch (e) {
      msg.textContent = e.message;
    }
  };
  root.appendChild(
    h(
      "div",
      { class: "center-page" },
      h(
        "div",
        { class: "panel wide" },
        h("h1", { text: "Create a dashboard" }),
        h("p", { class: "muted", text: "Your own board for your own Organizer and Family Meals accounts. Screens open it with the PIN; changing boards or keys needs the manager code." }),
        h("div", { class: "form-grid" }, field("Name", name), field("Address", id, location.host + "/t/" + "…"), field("Screen PIN", pin), field("PIN again", pin2), field("Manager code", mgr, "For editing boards and keys. Keep it to yourself.")),
        h("h3", { class: "section-title", text: "Connect (optional)" }),
        h("div", { class: "form-grid" }, Object.keys(keys).map((k) => field(config.sources[k].label + " API key", keys[k]))),
        msg,
        h("div", { class: "actions" }, h("a", { class: "btn", href: "/" }, "Cancel"), button("Create", create, "primary"))
      )
    )
  );
  name.focus();
}
