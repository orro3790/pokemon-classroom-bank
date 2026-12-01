"use strict";

const $ = (id) => document.getElementById(id);
const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (ch) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        ch
      ],
  );
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
let catalog,
  state,
  classId,
  personId,
  slot = 1,
  page = 0,
  busy = false;
let imported = null,
  toastTimer;
let selectedPeople = null;
const activeClass = () => state.classes.find((c) => c.id === classId);
const student = () => activeClass()?.students.find((s) => s.id === personId);
const species = (p) => catalog[p.species_id];
const art = (p, ext) =>
  "/sprites/" + species(p).id + (p.shiny ? "-shiny" : "") + "." + ext;
const habitat = (p) => (p ? species(p).habitat : "meadow");
const capsule = () => crypto.randomUUID();
const periodLabel = (value) =>
  value === "Demo"
    ? "Practice board"
    : new Intl.DateTimeFormat("en", { month: "long", year: "numeric" }).format(
        new Date(value + "-15T12:00:00"),
      );
const shortDays = {
  "Mon/Wed/Fri": "MWF",
  "Tue/Thu": "TTh",
  "Mon/Fri": "MF",
  "Sample class": "Demo",
};
const shortName = (title) => {
  const prefix = {
    "Let’s Speak": "LS",
    "Kopi Wang": "KW",
    "Next Grammar": "NG",
    "Junior Plus": "JP",
    "Pre Let’s": "PL",
    "Dr. Phonics": "DP",
    "Let’s Express": "LE",
    "Let’s Talk": "LT",
    "Pre Junior": "PJ",
  };
  for (const [name, code] of Object.entries(prefix))
    if (title.startsWith(name + " "))
      return code + (title.slice(name.length).match(/\d+/)?.[0] || "");
  return title;
};

async function api(path, data) {
  const options =
    data === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(data),
        };
  const response = await fetch(path, options);
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result.error || "Could not reach the local bank.");
    error.status = response.status;
    throw error;
  }
  return result;
}
function feedback(message) {
  const region =
    $("panel").open && $("panel-message") ? $("panel-message") : $("toast");
  region.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    region.textContent = "";
  }, 4200);
}
function sprite(p, animated = false, hidden = false) {
  const png = art(p, "png");
  const hasIdle = p.shiny ? species(p).shinyAnimated : species(p).animated;
  const source = animated && hasIdle && !reduced.matches ? art(p, "gif") : png;
  return (
    '<img class="pet" src="' +
    source +
    '" data-fallback="' +
    png +
    '" alt="' +
    (hidden ? "" : esc(species(p).name)) +
    '">'
  );
}
document.addEventListener(
  "error",
  (e) => {
    const img = e.target;
    if (
      img instanceof HTMLImageElement &&
      img.dataset.fallback &&
      img.getAttribute("src") !== img.dataset.fallback
    )
      img.src = img.dataset.fallback;
  },
  true,
);
function selectClass(id) {
  if (id !== classId) selectedPeople = null;
  classId = id;
  page = 0;
  localStorage.setItem("fc-class", String(id));
  renderBoard();
}
function boardName(name) {
  const [english, korean] = name.split(" · ");
  return korean
    ? "<strong>" +
        esc(english) +
        '</strong><small lang="ko">' +
        esc(korean) +
        "</small>"
    : esc(name);
}
function renderBoard() {
  const c = activeClass();
  if (!c) return;
  const periods = [...new Set(state.classes.map((c) => c.period))];
  $("period").innerHTML = periods
    .map(
      (p) =>
        '<option value="' +
        esc(p) +
        '" ' +
        (c.period === p ? "selected" : "") +
        ">" +
        esc(periodLabel(p)) +
        "</option>",
    )
    .join("");
  $("tabs").innerHTML = state.classes
    .filter((other) => other.period === c.period)
    .map(
      (other) =>
        '<button data-class="' +
        other.id +
        '" aria-current="' +
        (other.id === c.id) +
        '" title="' +
        esc(other.title + " · " + other.days + " " + other.time) +
        '">' +
        esc(shortName(other.title)) +
        (other.period === "Demo"
          ? ""
          : " · " + esc(shortDays[other.days] || other.days)) +
        "</button>",
    )
    .join("");
  document.body.classList.toggle("one-class", state.classes.length === 1);
  $("meeting").textContent =
    c.period === "Demo"
      ? "Fictional class"
      : periodLabel(c.period) + " · " + c.days + " · " + c.time;
  $("title").textContent = c.title;
  $("count").textContent =
    c.students.length +
    " " +
    (c.students.length === 1 ? "student" : "students");
  const pages = Math.max(1, Math.ceil(c.students.length / 12));
  page = Math.min(page, pages - 1);
  $("pages").innerHTML =
    pages === 1
      ? ""
      : '<button data-page="-1" aria-label="Previous page" ' +
        (page === 0 ? "disabled" : "") +
        ">‹</button> " +
        (page + 1) +
        " / " +
        pages +
        ' <button aria-label="Next page" data-page="1" ' +
        (page === pages - 1 ? "disabled" : "") +
        ">›</button>";
  $("board").innerHTML =
    c.students
      .slice(12 * page, 12 * page + 12)
      .map((s) => {
        const p = s.pets.find((p) => p.slot === s.lead);
        return (
          '<button class="student" data-person="' +
          esc(s.id) +
          '"><span class="student-head"><span class="student-name">' +
          boardName(s.name) +
          '</span><span class="level">' +
          (p ? "Lv. " + p.level : "—") +
          "</span></span>" +
          '<span class="field scenery ' +
          habitat(p) +
          '">' +
          (p ? sprite(p, true) : "") +
          '<span class="species"><span class="label">' +
          (p
            ? (p.shiny ? "✦ " : "") + esc(species(p).name)
            : "No Pokémon yet") +
          '</span><span class="coin" title="Market-day balance">' +
          s.points +
          '<small>' + (s.points === 1 ? "pt" : "pts") + "</small></span></span></span></button>"
        );
      })
      .join("") ||
    '<div class="empty-board"><h2>' +
      (c.status === "Unconfirmed"
        ? "Enrollment to confirm"
        : "No active students") +
      "</h2><p>Edit this group in the monthly roster, then import the updated CSV.</p><button data-settings>Teacher</button></div>";
  if (selectedPeople) {
    const activeIds = new Set(c.students.map((s) => s.id));
    selectedPeople = activeIds.size
      ? new Set([...selectedPeople].filter((id) => activeIds.has(id)))
      : null;
  }
  renderSelection();
}
function renderSelection() {
  const size = activeClass().students.length;
  const count = selectedPeople?.size || 0;
  $("select-students").disabled = !size;
  $("select-students").textContent = selectedPeople
    ? "Done selecting"
    : "Select students";
  $("select-students").setAttribute("aria-expanded", String(!!selectedPeople));
  $("group-tools").hidden = !selectedPeople;
  $("selected-count").textContent = count + " selected";
  $("select-all").disabled = count === size;
  $("clear-selection").disabled = !count;
  $("award-group").disabled = !count;
  for (const card of $("board").querySelectorAll("[data-person]")) {
    if (selectedPeople) {
      card.setAttribute("aria-pressed", String(selectedPeople.has(card.dataset.person)));
    } else {
      card.removeAttribute("aria-pressed");
    }
  }
}
async function savePointAction(storageKey, action) {
  // Reuse the receipt if a connection drops after SQLite commits the award.
  const previous = JSON.parse(sessionStorage.getItem(storageKey) || "null");
  const payload = JSON.stringify(action);
  const request = previous?.payload === payload ? previous.request : capsule();
  sessionStorage.setItem(storageKey, JSON.stringify({ payload, request }));
  const result = await api("/api/action", { ...action, request });
  sessionStorage.removeItem(storageKey);
  return result;
}
async function awardGroup() {
  if (!selectedPeople?.size) return;
  const reasonId = $("group-reason").value;
  const reason = state.point_reasons[reasonId];
  $("award-group").disabled = true;
  try {
    const result = await savePointAction("fc-group-award", {
      kind: "group-point",
      class_id: classId,
      people: [...selectedPeople].sort(),
      reason: reasonId,
    });
    selectedPeople = null;
    renderSelection();
    feedback(pointSign(reason.delta) + " " + pointUnit(reason.delta) + " each · " + result.awarded + (result.awarded === 1 ? " student" : " students"));
    $("select-students").focus();
  } catch (error) {
    if (error.status === 400) await refresh();
    throw error;
  } finally {
    renderSelection();
  }
  try {
    await refresh();
  } catch {
    feedback("Points saved. Reopen the board to see the balances.");
  }
}
async function refresh() {
  state = await api("/api/board");
  if (!activeClass()) {
    selectedPeople = null;
    classId = state.classes[0]?.id;
  }
  renderBoard();
}
function header(kicker, title) {
  return (
    '<div class="dialog-head"><div>' +
    (kicker ? '<div class="eyebrow">' + esc(kicker) + "</div>" : "") +
    "<h2>" +
    esc(title) +
    '</h2></div><button class="close" data-close aria-label="Close">×</button></div>'
  );
}
function showPanel() {
  if (!$("panel").open) $("panel").showModal();
}
function openStudent(id) {
  personId = id;
  slot = student().lead || 1;
  renderTeam();
  showPanel();
}
function renderTeam() {
  const s = student();
  if (!s) {
    $("panel").close();
    return;
  }
  const p = s.pets.find((p) => p.slot === slot);
  const team = Array.from({ length: 6 }, (_, i) => {
    const n = i + 1,
      pet = s.pets.find((p) => p.slot === n);
    return (
      '<button class="slot ' +
      (pet ? "" : "empty") +
      '" data-slot="' +
      n +
      '" aria-pressed="' +
      (n === slot) +
      '"><small>' +
      n +
      (n === s.lead ? " · LEAD" : "") +
      "</small>" +
      (pet
        ? sprite(pet) + "<span>" + esc(species(pet).name) + "</span>"
        : '<img class="empty-ball" src="/art/ball.png" alt=""><span>Empty</span>') +
      "</button>"
    );
  }).join("");
  let details;
  if (!p) {
    details =
      '<div class="team-detail"><div class="portrait scenery meadow"><img class="empty-ball" src="/art/ball.png" alt=""></div><div class="detail-text"><div class="eyebrow">Slot ' +
      slot +
      '</div><h3>Empty slot</h3><div class="actions"><button class="primary" data-act="catch">Catch a Pokémon</button></div></div></div>';
  } else {
    const name = esc(species(p).name);
    const actions =
      '<button class="primary" data-act="level">Level up</button>' +
      (s.lead === slot ? "" : '<button data-act="lead">Make lead</button>') +
      '<button class="danger" data-act="ask-release">Release</button>';
    details =
      '<div class="team-detail"><div class="portrait scenery ' +
      habitat(p) +
      '">' +
      sprite(p, true) +
      '</div><div class="detail-text"><div class="team-level"><strong>Level ' +
      p.level +
      "</strong>" + (p.shiny ? "<span>✦ Shiny</span>" : "") +
      (s.lead === slot ? "<span>Lead</span>" : "") +
      "</div><h3>" +
      name +
      '</h3><div class="actions team-actions">' +
      actions +
      "</div></div></div>";
  }
  $("content").innerHTML =
    header(activeClass().title + " · " + activeClass().days, s.name) +
    '<div class="balance"><div class="balance-row"><span class="coin">' +
    s.points +
    " market-day " +
    (s.points === 1 ? "point" : "points") +
    '</span><form id="adjust-points"><label for="point-amount">Adjust points</label>' +
    '<input id="point-amount" name="amount" type="text" placeholder="+40 or -5" autocomplete="off" spellcheck="false" required>' +
    '<button type="submit" class="primary">Apply</button></form></div>' +
    pointButtons() +
    "</div>" +
    '<div class="eyebrow">Team · ' +
    s.pets.length +
    ' / 6</div><div class="team">' +
    team +
    "</div>" +
    details +
    '<div role="status" id="panel-message"></div>';
}
function showSettings() {
  imported = null;
  const links = Object.entries(state.roster_links || {})
    .map(
      ([p, url]) =>
        '<a target="_blank" rel="noreferrer" href="' +
        esc(url) +
        '">' +
        periodLabel(p) +
        "</a>",
    )
    .join("");
  $("content").innerHTML =
    header("", "Teacher") +
    '<section class="settings-section setting-row"><h3>' +
    esc(activeClass().title) +
    '</h3><button class="primary" data-manage="students">Manage students</button></section>' +
    renderTabSettings() +
    classListForm() +
    '<details class="settings-section"><summary>Monthly roster CSV</summary><p>Import a complete month using the bank’s eight-column format, or download classroom edits for your spreadsheet.</p>' +
    (links ? '<p>' + links + '</p>' : '') +
    '<label>Choose roster CSV <input type="file" accept=".csv,text/csv" id="csv"></label><p id="import-status" role="status"></p><button class="primary" id="apply" hidden>Apply roster changes</button><div class="actions"><button data-manage="export">Download updated roster</button></div></details>' +
    '<details class="settings-section"><summary>Evolution levels</summary><p>Level up a creature to evolve it when its family has another stage.</p><form id="levels" class="setting-row"><label>First <input name="first" type="number" min="2" max="99" value="' +
    state.settings.first +
    '" required></label><label>Second <input name="second" type="number" min="3" max="100" value="' +
    state.settings.second +
    '" required></label><button>Save levels</button></form></details>' +
    '<section class="settings-section"><div class="setting-row"><h3>Catch animation</h3><button id="preview">Preview shiny catch</button></div></section><div role="status" id="panel-message"></div>';
  showPanel();
}
function requestFor(kind) {
  return { kind, request: capsule(), person: personId, class_id: classId };
}
function readPointAmount(value) {
  const text = value.trim().replace(/^−/, "-");
  const amount = Number(text);
  return /^[+-]?\d+$/.test(text) && Number.isSafeInteger(amount) ? amount : 0;
}
async function adjustPoints(form) {
  const field = form.elements.amount;
  const amount = readPointAmount(field.value);
  if (!amount) {
    field.setCustomValidity("Enter a nonzero whole number, such as 40 or -5.");
    field.reportValidity();
    return;
  }
  const submit = form.querySelector("button");
  submit.disabled = true;
  field.readOnly = true;
  try {
    const result = await savePointAction("fc-adjust:" + classId + ":" + personId, {
      kind: "adjust-points", class_id: classId, person: personId, amount,
    });
    form.reset();
    try {
      await refresh();
    } catch {
      // The adjustment was committed. Reflect its receipt even when the board read fails.
      for (const c of state.classes) {
        const member = c.students.find((s) => s.id === personId);
        if (member) member.points = result.points;
      }
      renderBoard();
    }
    renderTeam();
    const count = Math.abs(amount);
    feedback((amount > 0 ? "Added " : "Subtracted ") + count + (count === 1 ? " point." : " points."));
  } finally {
    submit.disabled = false;
    field.readOnly = false;
  }
}
async function mutate(kind, reason) {
  const s = student(),
    p = s.pets.find((p) => p.slot === slot);
  if (localStorage.getItem("fc-pending"))
    throw new Error("Reload the board to finish the open capsule first.");
  const request = requestFor(kind);
  if (kind === "catch") {
    request.slot = slot;
    await beginCatch(request);
    return;
  }
  if (kind === "point") request.reason = reason;
  else if (p) request.pet = p.id;
  const result = await api("/api/action", request);
  await refresh();
  renderTeam();
  const updated = student().pets.find((p) => p.slot === slot);
  feedback(
    {
      point: kind === "point"
        ? state.point_reasons[reason].label + " · " + pointSign(state.point_reasons[reason].delta) + " " + pointUnit(state.point_reasons[reason].delta)
        : "",
      lead: "Lead Pokémon changed.",
      release: "Pokémon released.",
      level: result.evolved
        ? "Evolved into " +
          (updated ? species(updated).name : "a new form") +
          "!"
        : "Level up!",
    }[kind],
  );
}
async function finishDraw() {
  if ($("done").hidden) return;
  const pending = localStorage.getItem("fc-pending");
  if (pending) {
    await refresh();
    renderTeam();
    localStorage.removeItem("fc-pending");
  }
  $("draw").close();
}
async function run(task) {
  if (busy) return;
  busy = true;
  try {
    await task();
  } catch (error) {
    feedback(error.message);
  } finally {
    busy = false;
  }
}
$("group-reason").onchange = updateGroupPointButton;
$("select-students").onclick = () => {
  if (busy) return;
  selectedPeople = selectedPeople ? null : new Set();
  renderSelection();
};
$("select-all").onclick = () => {
  if (busy) return;
  selectedPeople = new Set(activeClass().students.map((s) => s.id));
  renderSelection();
};
$("clear-selection").onclick = () => {
  if (busy) return;
  selectedPeople.clear();
  renderSelection();
};
$("award-group").onclick = () => run(awardGroup);
$("period").onchange = (e) => {
  if (busy) {
    e.target.value = activeClass().period;
    return;
  }
  selectClass(state.classes.find((c) => c.period === e.target.value).id);
};
$("tabs").onclick = (e) => {
  const b = e.target.closest("[data-class]");
  if (b && !busy) selectClass(Number(b.dataset.class));
};
$("pages").onclick = (e) => {
  const b = e.target.closest("[data-page]");
  if (b) {
    page += Number(b.dataset.page);
    renderBoard();
  }
};
$("board").onclick = (e) => {
  if (busy) return;
  const b = e.target.closest("[data-person]");
  if (b && selectedPeople) {
    const id = b.dataset.person;
    if (selectedPeople.has(id)) selectedPeople.delete(id);
    else selectedPeople.add(id);
    renderSelection();
  } else if (b) openStudent(b.dataset.person);
  else if (e.target.closest("[data-settings]")) showSettings();
};
$("rosters").onclick = () => {
  if (!busy) showSettings();
};
$("full").onclick = () =>
  run(() =>
    document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen(),
  );
$("panel").addEventListener("cancel", (e) => {
  if (busy) e.preventDefault();
});
$("draw").addEventListener("cancel", (e) => {
  e.preventDefault();
  run(finishDraw);
});
$("done").onclick = () => run(finishDraw);
$("content").addEventListener("click", (e) => {
  if (e.target.closest("button")?.type === "submit" && e.target.closest("form"))
    return;
  return run(async () => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.form && b.type === "submit") return;
    if (b.dataset.manage) {
      await handleRosterButton(b);
      return;
    }
    if (b.hasAttribute("data-close")) {
      $("panel").close();
      return;
    }
    if (b.dataset.slot) {
      slot = Number(b.dataset.slot);
      renderTeam();
      return;
    }
    if (b.dataset.act === "ask-release" || b.dataset.act === "cancel-release") {
      const confirming = b.dataset.act === "ask-release";
      const group = b.closest(".team-actions");
      const level = group.querySelector(".primary");
      const lead = group.querySelector('[data-act="lead"]');
      const release = group.querySelector(".danger");
      level.dataset.act = confirming ? "cancel-release" : "level";
      level.textContent = confirming ? "Cancel" : "Level up";
      if (lead) lead.disabled = confirming;
      release.dataset.act = confirming ? "release" : "ask-release";
      release.textContent = confirming ? "Confirm" : "Release";
      release.setAttribute(
        "aria-label",
        confirming ? "Confirm release" : "Release",
      );
      release.focus({ preventScroll: true });
      return;
    }
    if (b.dataset.act) {
      await mutate(b.dataset.act, b.dataset.reason);
      return;
    }
    if (b.id === "preview") {
      await catchShow(null);
      return;
    }
    if (b.id === "apply" && imported) {
      const result = await api("/api/roster/apply", imported);
      await refresh();
      const target = state.classes.find((c) => c.period === result.period);
      if (target) selectClass(target.id);
      $("panel").close();
      feedback(result.active + " active enrollments saved.");
      imported = null;
    }
  });
});
$("content").addEventListener("change", (e) => {
  if (e.target.id === "school-file" || e.target.id === "school-column") {
    const field = e.target;
    run(() => field.id === "school-file" ? readClassListFile(field.form) : fillClassNames(field.form));
    return;
  }
  if (e.target.id !== "csv") return;
  const file = e.target.files[0];
  run(async () => {
    imported = null;
    $("apply").hidden = true;
    $("import-status").textContent = "";
    if (!file) return;
    const csv = await file.text();
    const check = await api("/api/roster/preview", { csv });
    imported = { csv, token: check.token };
    $("import-status").textContent =
      periodLabel(check.period) +
      " · " +
      check.classes +
      " groups · " +
      check.active +
      " active. Add or restore " +
      check.add +
      ", rename " +
      check.rename +
      ", hide " +
      check.hide +
      ". Hidden students keep their collections and points.";
    $("apply").hidden = false;
  });
});
$("content").addEventListener("submit", (e) => {
  e.preventDefault();
  if (e.target.id === "class-list") {
    const form = e.target;
    run(() => saveClassList(form));
    return;
  }
  if (e.target.id === "adjust-points") {
    const form = e.target;
    run(() => adjustPoints(form));
    return;
  }
  if (e.target.id === "new-student" || e.target.matches(".rename-form")) {
    const form = e.target;
    const adding = form.id === "new-student";
    run(() => {
      if (adding) addId ??= "FC-" + capsule();
      return rosterChange(
        adding ? "add" : "rename",
        adding ? addId : form.dataset.id,
        [form.elements.english.value.trim(), form.elements.korean.value.trim()]
          .filter(Boolean)
          .join(" · "),
      );
    });
    return;
  }
  if (e.target.id !== "levels") return;
  run(async () => {
    const f = new FormData(e.target);
    await api("/api/settings", {
      first: Number(f.get("first")),
      second: Number(f.get("second")),
    });
    await refresh();
    feedback("Evolution levels saved.");
  });
});
$("content").addEventListener("input", (e) => {
  const field = e.target;
  if (field.id !== "point-amount") return;
  field.setCustomValidity("");
  const amount = readPointAmount(field.value);
  const apply = field.form.querySelector("button");
  if (amount) {
    field.dataset.delta = apply.dataset.delta = String(amount);
  } else {
    delete field.dataset.delta;
    delete apply.dataset.delta;
  }
});
async function start() {
  [catalog, state] = await Promise.all([
    api("/pokedex.json"),
    api("/api/board"),
  ]);
  $("group-reason").replaceChildren(...Object.entries(state.point_reasons).map(
    ([id, reason]) => new Option(pointSign(reason.delta) + " · " + reason.label, id),
  ));
  updateGroupPointButton();
  classId = Number(localStorage.getItem("fc-class"));
  if (!activeClass()) classId = state.classes[0]?.id;
  renderBoard();
  const pending = localStorage.getItem("fc-pending");
  if (pending) {
    const request = JSON.parse(pending);
    const c = state.classes.find((c) => c.id === request.class_id);
    if (!c?.students.some((s) => s.id === request.person)) {
      localStorage.removeItem("fc-pending");
      return;
    }
    selectClass(c.id);
    openStudent(request.person);
    slot = request.slot;
    renderTeam();
    await run(() => catchShow(request));
  }
}
start().catch((error) => feedback(error.message));
