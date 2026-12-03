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
let teacher = null;
const advanced = new URL(location.href).searchParams.has("advanced");
const teacherKey = key => "bank:" + teacher + ":" + key;
let imported = null,
  toastTimer;
let selectedPeople = null;
const activeClass = () => state.classes.find((c) => c.id === classId);
const student = () => activeClass()?.students.find((s) => s.id === personId);
const species = (p) => catalog[p.species_id];
const art = (p, ext) =>
  "sprites/" + species(p).id + (p.shiny ? "-shiny" : "") + "." + ext;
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
  if (teacher && path.startsWith("/api/")) {
    options.headers = { ...options.headers, "X-Bank-Teacher": teacher };
  }
  const response = await fetch(path, options);
  const result = await response.json();
  if (!response.ok) {
    if (response.status === 401 && teacher && path !== "/api/login") location.reload();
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
  localStorage.setItem(teacherKey("fc-class"), String(id));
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
  $("select-students").disabled = !c?.students.length;
  if (!c) {
    $("title").textContent = "Your classes";
    $("count").textContent = $("meeting").textContent = "";
    $("group-tools").hidden = true;
    $("board").innerHTML = '<div class="empty-board"><h2>Add your first class</h2><button data-settings>Manage classes</button></div>';
    document.body.classList.add("no-classes");
    return;
  }
  document.body.classList.remove("no-classes");
  const periods = [...new Set(state.classes.map((c) => c.period))];
  $("period").hidden = periods.length <= 1;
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
        (other.period === "Demo" || other.days === "School class"
          ? ""
          : " · " + esc(shortDays[other.days] || other.days)) +
        "</button>",
    )
    .join("");
  boardControls.syncTabs();
  $("meeting").textContent =
    c.period === "Demo"
      ? "Fictional class"
      : [periodLabel(c.period), c.days === "School class" ? "" : c.days, c.time].filter(Boolean).join(" · ");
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
          '</span><span class="coin" title="Points">' +
          '<span class="sr-only">Points </span>' + s.points +
          "</span></span></span></button>"
        );
      })
      .join("") ||
    '<div class="empty-board"><h2>' +
      (c.status === "Unconfirmed"
        ? "Enrollment to confirm"
        : "No active students") +
      "</h2><p>Open Teacher to manage this class.</p><button data-settings>Teacher</button></div>";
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
  $("select-students").setAttribute("aria-pressed", String(!!selectedPeople));
  $("group-tools").hidden = !selectedPeople;
  $("select-students").title = selectedPeople ? "Finish selecting students" : "Select students";
  $("select-all").textContent = count === size ? "Clear" : "Select all";
  $("award-group").disabled = $("subtract-group").disabled = !count;
  $("open-trade").disabled = count !== 2;
  $("open-trade").title = count === 2 ? "Trade Pokémon" : "Select two students to trade";
  for (const card of $("board").querySelectorAll("[data-person]")) {
    if (selectedPeople) {
      card.setAttribute("aria-pressed", String(selectedPeople.has(card.dataset.person)));
    } else {
      card.removeAttribute("aria-pressed");
    }
  }
}
async function saveBoardAction(storageKey, action) {
  // Reuse the receipt if the connection drops after the bank commits the change.
  storageKey = teacherKey(storageKey);
  const previous = JSON.parse(sessionStorage.getItem(storageKey) || "null");
  const payload = JSON.stringify(action);
  const request = previous?.payload === payload ? previous.request : capsule();
  sessionStorage.setItem(storageKey, JSON.stringify({ payload, request }));
  const result = await api("/api/action", { ...action, request });
  sessionStorage.removeItem(storageKey);
  return result;
}
async function savePointAction(storageKey, action) {
  const result = await saveBoardAction(storageKey, action);
  bankAudio.points(action.amount ?? state.point_reasons[action.reason].delta);
  return result;
}
function openGroupAward(direction) {
  if (busy || !selectedPeople?.size) return;
  const removing = direction < 0;
  const form = $("group-amount-form");
  form.dataset.direction = String(direction);
  $("group-title").textContent = removing ? "Remove points" : "Award points";
  $("group-art").className = "item-art " + (removing ? "art-subtract" : "art-add");
  $("group-target").textContent = activeClass().title;
  $("group-error").textContent = "";
  $("group-amount").setCustomValidity("");
  $("group-amount").value = "1";
  $("group-dialog").showModal();
  $("group-amount").select();
}
async function awardGroup(amount) {
  const form = $("group-amount-form");
  const submit = form.querySelector('[type="submit"]');
  submit.disabled = $("cancel-group").disabled = $("group-amount").readOnly = true;
  $("group-error").textContent = "";
  try {
    const result = await savePointAction("fc-group-award", {
      kind: "group-point", class_id: classId, people: [...selectedPeople].sort(), amount,
    });
    $("group-dialog").close();
    selectedPeople = null;
    renderSelection();
    $("select-students").focus({preventScroll: true});
    feedback(pointSign(amount) + " per student");
    try { await refreshChanges(result); } catch { feedback("Points saved. Reload to see the balances."); }
  } catch (error) {
    if (error.status === 400) {
      $("group-dialog").close();
      await refresh();
      feedback(error.message);
    } else {
      $("group-error").textContent = "Could not confirm the change. Try Apply again.";
    }
  } finally {
    submit.disabled = $("cancel-group").disabled = $("group-amount").readOnly = false;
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
async function refreshChanges(result) {
  if (!result?.updates) return refresh();
  const byId = new Map(result.updates.map(person => [person.id, person]));
  for (const group of state.classes) {
    for (const person of group.students) {
      if (byId.has(person.id)) Object.assign(person, byId.get(person.id));
    }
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
      "</small>" +
      (pet
        ? sprite(pet) + "<span>" + esc(species(pet).name) + "</span>"
        : '<img class="empty-ball" src="art/ball.png" alt=""><span>Empty</span>') +
      "</button>"
    );
  }).join("");
  let details;
  if (!p) {
    details =
      '<div class="team-detail"><div class="portrait scenery meadow"><img class="empty-ball" src="art/ball.png" alt=""></div><div class="detail-text"><div class="eyebrow">Slot ' +
      slot +
      '</div><h3>Empty slot</h3><div class="actions"><button class="primary" data-act="catch">Catch a Pokémon</button></div></div></div>';
  } else {
    const name = esc(species(p).name);
    const actions =
      '<button class="level-action" data-act="level">Level up</button>' +
      '<button class="release-action" data-act="ask-release">Release</button>' +
      (s.lead === slot ? "" : '<button data-act="lead">Show on board</button>');
    details =
      '<div class="team-detail"><div class="portrait scenery ' +
      habitat(p) +
      '">' +
      sprite(p, true) +
      '</div><div class="detail-text"><div class="pet-heading"><h3>' + name +
      '</h3><span class="pet-level"><span class="sr-only">Level </span><span aria-hidden="true">Lv. </span>' + p.level +
      '</span></div>' + speciesFacts(p) + '<div class="actions team-actions">' +
      actions +
      "</div></div></div>";
  }
  $("content").innerHTML =
    header(activeClass().title + " · " + activeClass().days, s.name) +
    '<div class="balance"><div class="balance-row"><span class="coin" title="Points"><span class="sr-only">Points </span>' +
    s.points +
    '</span><form id="adjust-points"><label for="point-amount">Adjust points</label>' +
    '<input id="point-amount" name="amount" type="text" placeholder="+40 or -5" autocomplete="off" spellcheck="false" required>' +
    '<button type="submit">Apply</button></form></div>' +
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
function advancedSettings() {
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
  return (classListForm(true) +
    '<section class="settings-section"><h3>Monthly roster CSV</h3><p>Import a complete month using the bank’s eight-column format, or download classroom edits for your spreadsheet.</p>' +
    (links ? '<p>' + links + '</p>' : '') +
    '<label>Choose roster CSV <input type="file" accept=".csv,text/csv" id="csv"></label><p id="import-status" role="status"></p><button class="primary" id="apply" hidden>Apply roster changes</button><div class="actions"><button data-manage="export">Download updated roster</button></div></section>' +
    '<section class="settings-section"><h3>Evolution levels</h3><p>Level up a creature to evolve it when its family has another stage.</p><form id="levels" class="setting-row"><label>First <input name="first" type="number" min="2" max="99" value="' +
    state.settings.first +
    '" required></label><label>Second <input name="second" type="number" min="3" max="100" value="' +
    state.settings.second +
    '" required></label><button class="primary">Save levels</button></form></section>' +
    '<section class="settings-section"><div class="setting-row"><h3>Catch animation</h3><button id="preview">Preview shiny catch</button></div></section><div role="status" id="advanced-message"></div>');
}
function soundRow(key, title) {
  const prefs = bankAudio.settings;
  return `<div class="audio-row"><label for="${key}-volume">${title}</label>
    <input id="${key}-volume" aria-label="${title} volume" data-volume="${key}" type="range" min="0" max="100" value="${prefs[key]}" style="--volume:${Number(prefs[key])}%">
    <label class="mute-control"><input type="checkbox" aria-label="Mute ${title.toLowerCase()}" data-mute="${key}" ${prefs[key+"Muted"] ? "checked" : ""}>Mute</label></div>`;
}
function teacherPage(title, body, {home = false, context = ""} = {}) {
  $("content").innerHTML = `<div class="teacher-screen">
    <div class="teacher-head">
      ${home ? "" : '<button class="teacher-back" data-manage="teacher" aria-label="Back to teacher settings">‹ Back</button>'}
      <div><h2 tabindex="-1">${esc(title)}</h2>${context ? `<p>${esc(context)}</p>` : ""}</div>
      <button class="close" data-close aria-label="Close">×</button>
    </div>${body}<div role="status" id="panel-message"></div></div>`;
  showPanel();
  $("panel").scrollTop = 0;
  $("content").querySelector("h2").focus({preventScroll: true});
}
function showSettings(page = "home") {
  const c = activeClass();
  if (page === "add") return teacherPage("Add class", classListForm(false));
  if (page === "tabs" && c) return teacherPage("Class tabs", renderTabSettings(), {context: c.title});
  if (page === "advanced" && advanced) return teacherPage("Advanced settings", advancedSettings());
  if (page === "rename" && c) return teacherPage("Rename class",
    `<form id="rename-class" class="teacher-form"><label>Class name<input name="title" maxlength="64" value="${esc(c.title)}" required></label>
    <button class="primary">Save name</button></form>`);
  if (page === "password") return teacherPage("Change password", `<form id="password" class="teacher-form">
      <label>Current password<input name="current" type="password" maxlength="256" autocomplete="current-password" required></label>
      <label>New password<input name="password" type="password" maxlength="256" autocomplete="new-password" required></label>
      <button class="primary">Save password</button></form>`);
  teacherPage("Teacher settings", `<div class="teacher-columns">
    <section class="teacher-class">
      <h3><span aria-hidden="true" class="item-art art-group"></span>${c ? esc(c.title) : "Classes"}</h3>
      ${c ? '<button class="primary" data-manage="students">Manage students</button>' : ""}
      <div class="class-choices">
        <button ${c ? "" : 'class="primary"'} data-settings-page="add">Add class</button>
        ${c ? '<button data-settings-page="rename">Rename class</button>' : ""}
        ${c && state.available.length > 1 ? '<button data-settings-page="tabs">Class tabs</button>' : ""}
      </div>
    </section>
    <section class="teacher-sound">
      <h3><span aria-hidden="true" class="item-art"></span>Sound</h3>
      ${soundRow("music", "Music")}${soundRow("effects", "Sound effects")}
      <label class="mute-control master-mute"><input id="mute-all" type="checkbox" ${bankAudio.settings.allMuted ? "checked" : ""}>Mute all sounds</label>
    </section>
    </div><footer class="teacher-footer">
      <strong>${esc(teacher)}</strong><button data-settings-page="password">Change password</button>
      ${advanced ? '<button data-settings-page="advanced">Advanced settings</button>' : ""}
      <a href="credits.html?v=786163fcf8" target="_blank" rel="noopener">Credits</a><button id="logout">Sign out</button>
    </footer>`, {home: true});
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
      await refreshChanges(result);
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
  if (localStorage.getItem(teacherKey("fc-pending")))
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
  if (kind === "point") bankAudio.points(state.point_reasons[reason].delta);
  await refreshChanges(result);
  renderTeam();
  const updated = student().pets.find((p) => p.slot === slot);
  feedback(
    {
      point: kind === "point"
        ? state.point_reasons[reason].label + " · " + pointSign(state.point_reasons[reason].delta) + " " + pointUnit(state.point_reasons[reason].delta)
        : "",
      lead: "Board Pokémon changed.",
      release: "Pokémon released.",
      level: result.evolved
        ? "Evolved into " +
          (updated ? species(updated).name : "a new form") +
          "!"
        : "Level up!",
    }[kind],
  );
}
async function finishDraw(keep = false) {
  if ($("done").hidden) return;
  const pending = localStorage.getItem(teacherKey("fc-pending"));
  bankAudio.stopCall();
  if (keep && pending) bankAudio.keep();
  if (pending) {
    await refreshChanges(revealedChanges);
    renderTeam();
    revealedChanges = null;
    localStorage.removeItem(teacherKey("fc-pending"));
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
$("select-students").onclick = () => {
  if (busy) return;
  selectedPeople = selectedPeople ? null : new Set();
  renderSelection();
};
$("select-all").onclick = () => {
  if (busy || !selectedPeople) return;
  const students = activeClass().students;
  selectedPeople = selectedPeople.size === students.length ? new Set() : new Set(students.map(s => s.id));
  renderSelection();
};
$("award-group").onclick = () => openGroupAward(1);
$("subtract-group").onclick = () => openGroupAward(-1);
$("open-trade").onclick = () => {
  if (busy || selectedPeople?.size !== 2) return;
  const teams = activeClass().students.filter(s => selectedPeople.has(s.id));
  $("trade-teams").innerHTML = teams.map((s, i) => {
    const choices = s.pets.map(p => `<label class="trade-choice">
      <input type="radio" name="offer-${i}" value="${esc(p.id)}" data-person="${esc(s.id)}"
        data-level="${p.level}" ${s.pets.length === 1 ? "checked" : ""} required>
      ${sprite(p, false, true)}<span><strong>${esc(species(p).name)}</strong>
      <small>Lv. ${p.level}${p.shiny ? " · ✦ Shiny" : ""} · Slot ${p.slot}</small></span></label>`).join("");
    return `<fieldset class="trade-team"><legend>${esc(s.name)}</legend>
      <div class="trade-options">${choices || "<p>No Pokémon to trade yet.</p>"}</div></fieldset>`;
  }).join("");
  $("trade-error").textContent = "";
  updateTradeButton();
  $("trade-dialog").showModal();
  $("trade-title").focus();
};
function updateTradeButton() {
  $("confirm-trade").disabled = $("trade-teams").querySelectorAll("input:checked").length !== 2;
}
$("trade-form").onchange = updateTradeButton;
$("cancel-trade").onclick = () => $("trade-dialog").close();
$("trade-dialog").oncancel = e => { if (busy) e.preventDefault(); };
$("trade-form").onsubmit = e => {
  e.preventDefault();
  const offers = Array.from($("trade-teams").querySelectorAll("input:checked"), input => ({
    person: input.dataset.person, pet: input.value, level: Number(input.dataset.level),
  }));
  if (offers.length !== 2) return;
  run(async () => {
    const dialog = $("trade-dialog");
    const fields = dialog.querySelectorAll("fieldset");
    fields.forEach(field => { field.disabled = true; });
    $("confirm-trade").disabled = $("cancel-trade").disabled = true;
    $("trade-error").textContent = "";
    try {
      const result = await saveBoardAction("fc-trade", {kind: "trade", class_id: classId, offers});
      dialog.close();
      selectedPeople = null;
      renderSelection();
      $("select-students").focus({preventScroll: true});
      try {
        await refreshChanges(result);
        feedback("Pokémon traded.");
      } catch { feedback("Trade saved. Reload to see both teams."); }
    } catch (error) {
      if (error.status === 400) {
        dialog.close();
        await refresh();
        feedback(error.message);
      } else {
        $("trade-error").textContent = "Could not confirm the trade. Try again.";
      }
    } finally {
      fields.forEach(field => { field.disabled = false; });
      $("cancel-trade").disabled = false;
      updateTradeButton();
    }
  });
};
$("cancel-group").onclick = () => $("group-dialog").close();
$("group-dialog").oncancel = e => { if (busy) e.preventDefault(); };
$("group-amount").oninput = e => e.target.setCustomValidity("");
$("group-amount-form").onsubmit = e => {
  e.preventDefault();
  const field = $("group-amount");
  const value = Number(field.value);
  if (!Number.isSafeInteger(value) || value <= 0) {
    field.setCustomValidity("Enter a positive whole number.");
    field.reportValidity();
    return;
  }
  if (selectedPeople?.size) run(() => awardGroup(value * Number(e.target.dataset.direction)));
};
$("period").onchange = (e) => {
  if (busy) {
    e.target.value = activeClass().period;
    return;
  }
  selectClass(state.classes.find((c) => c.period === e.target.value).id);
};
$("tabs").onclick = (e) => {
  const b = e.target.closest("[data-class]");
  if (b && !busy) {
    selectClass(Number(b.dataset.class));
    $("tabs").querySelector('[aria-current="true"]')?.focus({preventScroll: true});
  }
};
$("pages").onclick = (e) => {
  const b = e.target.closest("[data-page]");
  if (b) {
    page += Number(b.dataset.page);
    renderBoard();
  }
};
$("board").addEventListener("pointerover", e => {
  const card = e.target.closest(".student");
  if (e.pointerType !== "mouse" || !card || card.contains(e.relatedTarget) || !card.querySelector(".pet")) return;
  bankAudio.hover();
});
$("board").onclick = (e) => {
  if (busy) return;
  const b = e.target.closest("[data-person]");
  if (b && selectedPeople) {
    const id = b.dataset.person;
    if (selectedPeople.has(id)) selectedPeople.delete(id);
    else selectedPeople.add(id);
    renderSelection();
  } else if (b) {
    openStudent(b.dataset.person);
    bankAudio.openTeam();
  } else if (e.target.closest("[data-settings]")) showSettings();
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
document.addEventListener("fullscreenchange", () => {
  const full = Boolean(document.fullscreenElement);
  $("full").firstElementChild.className = "item-art " + (full ? "art-contract" : "art-expand");
  $("full").title = full ? "Exit full screen" : "Full screen";
  $("full").setAttribute("aria-label", $("full").title);
});
$("panel").addEventListener("cancel", (e) => {
  if (busy) e.preventDefault();
});
$("draw").addEventListener("cancel", (e) => {
  e.preventDefault();
  run(finishDraw);
});
$("done").onclick = () => run(() => finishDraw(true));
$("content").addEventListener("click", (e) => {
  if (e.target.closest("button")?.type === "submit" && e.target.closest("form"))
    return;
  return run(async () => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.id === "logout") {
      await api("/api/logout", {});
      sessionChanges?.postMessage("changed");
      location.reload();
      return;
    }
    if (b.form && b.type === "submit") return;
    if (b.dataset.settingsPage) {
      showSettings(b.dataset.settingsPage);
      return;
    }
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
      const level = group.querySelector(".level-action");
      const lead = group.querySelector('[data-act="lead"]');
      const release = group.querySelector(".release-action");
      level.dataset.act = confirming ? "cancel-release" : "level";
      level.textContent = confirming ? "Cancel" : "Level up";
      if (lead) lead.disabled = confirming;
      release.dataset.act = confirming ? "release" : "ask-release";
      release.textContent = confirming ? "Confirm release" : "Release";
      release.classList.toggle("danger", confirming);
      (confirming ? level : release).focus({ preventScroll: true });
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
  if (e.target.id === "mute-all") {
    bankAudio.setAllMuted(e.target.checked);
    return;
  }
  if (e.target.dataset.mute) {
    bankAudio.configure(e.target.dataset.mute + "Muted", e.target.checked);
    return;
  }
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
  if (!busy && e.target.id !== "adjust-points") bankAudio.submit();
  if (e.target.id === "password" || e.target.id === "rename-class") {
    const form = e.target;
    run(async () => {
      const data = Object.fromEntries(new FormData(form));
      if (form.id === "password") {
        await api("/api/password", data);
        sessionChanges?.postMessage("changed");
      } else {
        await api("/api/class/name", { ...data, class_id: classId });
        await refresh();
      }
      showSettings();
      feedback(form.id === "password" ? "Password changed." : "Class name saved.");
    });
    return;
  }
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
  if (field.dataset.volume) {
    field.style.setProperty("--volume", field.value + "%");
    bankAudio.configure(field.dataset.volume, Number(field.value));
  }
  if (field.id !== "point-amount") return;
  field.setCustomValidity("");
  const amount = readPointAmount(field.value);
  if (amount) {
    field.dataset.delta = String(amount);
  } else {
    delete field.dataset.delta;
  }
});
const sessionChanges = window.BroadcastChannel ? new BroadcastChannel("bank-session") : null;
if (sessionChanges) sessionChanges.onmessage = () => location.reload();
window.addEventListener("pageshow", e => { if (e.persisted) location.reload(); });
function renderSplashSound() {
  const button = $("splash-mute");
  const muted = Boolean(bankAudio.settings.allMuted);
  button.setAttribute("aria-pressed", String(muted));
  button.title = muted ? "Unmute all sounds" : "Mute all sounds";
  button.setAttribute("aria-label", button.title);
  $("splash-play").hidden = !bankAudio.needsGesture();
}
$("splash-mute").onclick = () => bankAudio.setAllMuted(!bankAudio.settings.allMuted);
$("splash-play").onclick = bankAudio.startMusic;
document.addEventListener("bank-audio-change", renderSplashSound);
renderSplashSound();
function showLogin() {
  bankAudio.setScene("title");
  if (!document.querySelector(".wings"))
    document.querySelector(".arena").after($("wings").content.cloneNode(true));
}
async function enter(name, changePassword = false) {
  teacher = name;
  if (changePassword) {
    showLogin();
    $("first-password").showModal();
    return;
  }
  if (name === "Matt") {
    for (const key of Object.keys(sessionStorage)) {
      if (key === "fc-group-award" || key.startsWith("fc-adjust:")) {
        const scoped = teacherKey(key);
        if (!sessionStorage.getItem(scoped)) sessionStorage.setItem(scoped, sessionStorage.getItem(key));
        sessionStorage.removeItem(key);
      }
    }
    for (const key of ["fc-class", "fc-pending"]) {
      const old = localStorage.getItem(key);
      if (old !== null && !localStorage.getItem(teacherKey(key))) localStorage.setItem(teacherKey(key), old);
      localStorage.removeItem(key);
    }
  }
  [catalog, state] = await Promise.all([
    api("pokedex.json"),
    api("/api/board"),
  ]);
  document.body.classList.remove("locked");
  $("splash").hidden = true;
  bankAudio.setScene("board");
  classId = Number(localStorage.getItem(teacherKey("fc-class")));
  if (!activeClass()) classId = state.classes[0]?.id;
  renderBoard();
  const pending = localStorage.getItem(teacherKey("fc-pending"));
  if (pending) {
    const request = JSON.parse(pending);
    const c = state.classes.find((c) => c.id === request.class_id);
    if (!c?.students.some((s) => s.id === request.person)) {
      localStorage.removeItem(teacherKey("fc-pending"));
      return;
    }
    selectClass(c.id);
    openStudent(request.person);
    slot = request.slot;
    renderTeam();
    await run(() => catchShow(request));
  }
}
$("login").onsubmit = async e => {
  e.preventDefault();
  const form = e.target, button = form.querySelector("button");
  if (button.disabled) return;
  button.disabled = true;
  bankAudio.submit();
  $("login-error").textContent = "";
  try {
    const result = await api("/api/login", Object.fromEntries(new FormData(form)));
    form.reset();
    sessionChanges?.postMessage("changed");
    await enter(result.teacher, result.change_password);
  } catch (error) {
    $("login-error").textContent = error.message;
  } finally {
    button.disabled = false;
  }
};
async function start() {
  const {teacher: name, change_password} = await api("/api/session");
  if (name) await enter(name, change_password);
  else showLogin();
}
$("first-password").addEventListener("cancel", event => event.preventDefault());
$("leave-setup").onclick = async () => { await api("/api/logout", {}); location.reload(); };
$("first-password").querySelector("form").onsubmit = async event => {
  event.preventDefault();
  const form = event.target, save = form.querySelector(".primary"), error = form.querySelector('[role="alert"]');
  if (save.disabled) return;
  save.disabled = true;
  try {
    await api("/api/password", {password: form.elements.password.value});
    form.reset();
    sessionChanges?.postMessage("changed");
    try {
      await enter(teacher);
      $("first-password").close();
    } catch { location.reload(); }
  } catch (failure) { error.textContent = failure.message; }
  finally { save.disabled = false; }
};
start().catch(() => { showLogin(); $("login-error").textContent = "Could not open the bank. Try again."; });
