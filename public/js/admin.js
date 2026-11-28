// The platform administrator's console: tenants, sign-up, locks.

import { h, clear, icon, api, button, field, modal, toast, ago, copyText } from "./core.js";

export async function adminApp(root) {
  document.documentElement.setAttribute("data-theme", "dark");
  document.title = "Administrator · Home Dashboard";
  try {
    await draw(root, await api("/api/admin/overview"));
  } catch (e) {
    if (e.status === 401) login(root);
    else clear(root).appendChild(h("div", { class: "center-page" }, h("div", { class: "panel" }, h("p", { class: "form-error", text: e.message }))));
  }
}

function login(root) {
  clear(root);
  const pw = h("input", { type: "password", autocomplete: "current-password" });
  const msg = h("div", { class: "form-error", role: "alert" });
  const go = async () => {
    try {
      await api("/api/admin/login", { method: "POST", body: { password: pw.value } });
      adminApp(root);
    } catch (e) {
      msg.textContent = e.message;
      pw.select();
    }
  };
  pw.addEventListener("keydown", (e) => {
    if (e.key === "Enter") go();
  });
  root.appendChild(h("div", { class: "center-page" }, h("div", { class: "panel" }, h("h1", { text: "Administrator" }), field("Admin password", pw), msg, h("div", { class: "actions" }, button("Sign in", go, "primary")))));
  pw.focus();
}

function secretsModal(title, info) {
  const m = modal(title);
  m.body.appendChild(h("p", { class: "muted", text: "Shown once. Hand these to the dashboard's owner; they can change both in Settings." }));
  Object.keys(info).forEach((k) => {
    m.body.appendChild(h("div", { class: "secret-row" }, h("span", { class: "muted", text: k }), h("code", { class: "secret", text: info[k] }), button("Copy", () => copyText(info[k]), "small", "copy")));
  });
  m.foot.appendChild(button("Done", () => m.close(), "primary"));
}

async function draw(root, o) {
  clear(root);
  const refresh = async () => draw(root, await api("/api/admin/overview"));
  const act = async (id, patch, label) => {
    try {
      const r = await api("/api/admin/tenants/" + id, { method: "PATCH", body: patch });
      const shown = {};
      if (r.pin) shown["New PIN"] = r.pin;
      if (r.managerCode) shown["New manager code"] = r.managerCode;
      if (Object.keys(shown).length) secretsModal(label + " · " + id, shown);
      else toast(label + " done");
      refresh();
    } catch (e) {
      toast(e.message, "warn");
    }
  };

  const signupToggle = button(o.signup === "open" ? "Close sign-up" : "Open sign-up", async () => {
    await api("/api/admin/settings", { method: "PUT", body: { signup: o.signup === "open" ? "closed" : "open" } });
    refresh();
  }, "small");

  const rows = o.tenants.map((t) =>
    h(
      "tr",
      { class: t.status !== "active" ? "muted" : "" },
      h("td", null, h("a", { href: "/t/" + t.id, target: "_blank", rel: "noopener", text: t.id }), t.is_owner ? h("span", { class: "badge tone-good" }, "default") : null),
      h("td", { dir: "auto", text: t.name }),
      h("td", null, t.status === "active" ? h("span", { class: "badge tone-good" }, icon("check"), "active") : h("span", { class: "badge tone-critical" }, icon("alert"), "disabled")),
      h("td", null, ["organizer", "meals"].map((k) => (t.key_hints[k] ? h("span", { class: "chip", text: k + " " + t.key_hints[k] }) : h("span", { class: "chip off", text: k + " —" })))),
      h("td", { class: "num", text: String(t.boards) }),
      h("td", { text: t.last_seen_at ? ago(t.last_seen_at) : "never" }),
      h("td", { class: "num", text: String(t.requests) }),
      h(
        "td",
        { class: "admin-actions" },
        button("Reset PIN", () => confirm("Reset the PIN of " + t.id + "? All its screens sign out.") && act(t.id, { resetPin: true }, "Reset PIN"), "small"),
        button("Reset manager code", () => confirm("Reset the manager code of " + t.id + "?") && act(t.id, { resetManagerCode: true }, "Reset manager code"), "small"),
        button("Check keys", async () => {
          try {
            const k = await api("/api/admin/tenants/" + t.id + "/keys");
            const lines = {};
            lines["Passcodes on screens"] = k.show_passcodes ? "shown" : "hidden (Settings switch off)";
            if (k.organizer) lines["Organizer key"] = !k.organizer.connected ? "not connected" : k.organizer.ok ? (k.organizer.key_name || "ok") + " · scopes: " + (k.organizer.scopes || []).join(", ") + (k.organizer.passcodes_allowed ? " · passcodes allowed" : " · NO passcodes (needs “include passcodes”)") : "rejected: " + (k.organizer.error || k.organizer.status);
            if (k.meals) lines["Family meals key"] = !k.meals.connected ? "not connected" : k.meals.ok ? "ok" : "rejected: " + (k.meals.error || k.meals.status);
            const m = modal("Keys · " + t.id);
            Object.keys(lines).forEach((name) => m.body.appendChild(h("div", { class: "secret-row" }, h("span", { class: "muted", text: name }), h("span", { text: lines[name] }))));
            m.foot.appendChild(button("Close", () => m.close(), "primary"));
          } catch (e) {
            toast(e.message, "warn");
          }
        }, "small"),
        button("Sign out screens", () => act(t.id, { signOutAll: true }, "Sign out screens"), "small"),
        o.locks.some((l) => l.key.indexOf("pin:" + t.id) === 0) ? button("Clear lock-outs", () => act(t.id, { clearLocks: true }, "Clear lock-outs"), "small") : null,
        t.is_owner ? null : button(t.status === "active" ? "Disable" : "Enable", () => act(t.id, { status: t.status === "active" ? "disabled" : "active" }, t.status === "active" ? "Disable" : "Enable"), "small"),
        t.is_owner ? null : button("Delete", async () => {
          if (prompt("Type " + t.id + " to delete this dashboard and its boards.") !== t.id) return;
          await api("/api/admin/tenants/" + t.id, { method: "DELETE" });
          refresh();
        }, "small danger")
      )
    )
  );

  const newId = h("input", { type: "text", placeholder: "address", autocapitalize: "off" });
  const newName = h("input", { type: "text", placeholder: "Name" });
  const create = async () => {
    try {
      const r = await api("/api/admin/tenants", { method: "POST", body: { id: newId.value.trim().toLowerCase(), name: newName.value.trim() } });
      secretsModal("Created " + r.tenant.id, { Address: location.origin + "/t/" + r.tenant.id, PIN: r.pin, "Manager code": r.managerCode });
      refresh();
    } catch (e) {
      toast(e.message, "warn");
    }
  };

  root.appendChild(
    h(
      "div",
      { class: "admin" },
      h("header", { class: "topbar" }, h("div", { class: "bar-left" }, h("span", { class: "board-name", text: "Administrator" }), h("span", { class: "tenant-name", text: location.host })), h("div", { class: "bar-right" }, button("Refresh", refresh, "", "refresh"), button("Sign out", async () => { await api("/api/admin/logout", { method: "POST" }); login(root); }, "", "logout"))),
      h(
        "section",
        { class: "admin-section" },
        h("div", { class: "tiles" },
          h("div", { class: "tile" }, h("div", { class: "tile-label", text: "Dashboards" }), h("div", { class: "tile-value", text: String(o.tenants.length) })),
          h("div", { class: "tile" }, h("div", { class: "tile-label", text: "Owner dashboard" }), h("div", { class: "tile-value", text: o.defaultTenant })),
          h("div", { class: "tile" }, h("div", { class: "tile-label", text: "Sign-up" }), h("div", { class: "tile-value", text: o.signup }), signupToggle),
          h("div", { class: "tile" + (o.locks.length ? " tone-warning" : "") }, h("div", { class: "tile-label", text: "Active lock-outs" }), h("div", { class: "tile-value", text: String(o.locks.length) }), o.locks.length ? h("div", { class: "tile-sub", text: o.locks.map((l) => l.key).join(", ") }) : null)
        )
      ),
      h("section", { class: "admin-section" }, h("h2", { text: "New dashboard" }), h("div", { class: "inline" }, newId, newName, button("Create", create, "primary", "plus")), h("p", { class: "muted", text: "A PIN and manager code are generated and shown once. The owner adds their own API keys in Settings." })),
      h(
        "section",
        { class: "admin-section" },
        h("h2", { text: "Dashboards" }),
        h("div", { class: "table-wrap" }, h("table", { class: "admin-table" }, h("thead", null, h("tr", null, ["Address", "Name", "Status", "Keys", "Boards", "Last seen", "Requests", ""].map((x) => h("th", { text: x })))), h("tbody", null, rows)))
      )
    )
  );
}
