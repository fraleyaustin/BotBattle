/* Battle Bots — shared helpers (store, api, esc) and the join page. */
"use strict";

const API = "api.php";

const store = {
  get name() {
    return localStorage.getItem("bb_name") || "";
  },
  set name(v) {
    localStorage.setItem("bb_name", v);
  },
  get gm() {
    return localStorage.getItem("bb_gm") === "1";
  },
  set gm(v) {
    localStorage.setItem("bb_gm", v ? "1" : "0");
  },
  forget() {
    localStorage.removeItem("bb_name");
    localStorage.removeItem("bb_gm");
  },
};

// Rejects on network failure or timeout so callers can show an "offline" state.
async function api(action, data, timeoutMs = 8000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const opts = data ? { method: "POST", body: new URLSearchParams(data) } : {};
    const res = await fetch(`${API}?action=${action}`, { ...opts, signal: ctrl.signal });
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function esc(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c],
  );
}

window.store = store;
window.api = api;
window.esc = esc;

/* ---------------- Join page ---------------- */
function initJoin() {
  if (store.name) {
    location.replace("garage.php");
    return;
  }
  const form = document.getElementById("joinForm");
  const err = document.getElementById("error");
  const btn = document.getElementById("joinBtn");
  const input = document.getElementById("nameInput");
  const crew = document.getElementById("crewCount");
  input.focus();

  api("state", { name: "" })
    .then((r) => {
      if (r && r.ok && crew) {
        const n = r.players.length;
        crew.textContent = n
          ? `${n} pilot${n === 1 ? "" : "s"} already in the garage`
          : "Be the first pilot in the garage";
      }
    })
    .catch(() => {});

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    err.textContent = "";
    const name = input.value.trim();
    if (!name) {
      err.textContent = "Please enter a name.";
      input.focus();
      return;
    }
    btn.disabled = true;
    btn.textContent = "Joining…";
    try {
      const r = await api("join", { name });
      if (!r.ok) {
        err.textContent = r.error || "Could not join.";
        return;
      }
      store.name = r.name;
      store.gm = r.isGM;
      location.href = "garage.php";
    } catch {
      err.textContent = "Server unreachable. Is Apache running?";
    } finally {
      btn.disabled = false;
      btn.textContent = "Enter the Garage";
    }
  });
}

if (window.PAGE === "join") initJoin();
