"use strict";

let editingPerson = null;
let rosterStudents = [];
let addId = null;

function classListForm() {
  const now = new Date();
  const month = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0");
  return `<details class="settings-section"><summary>Import a class list</summary>
    <form id="class-list">
      <div class="class-list-fields">
        <label>Class name<input name="title" maxlength="64" placeholder="Grade 4A" required></label>
        <label>Filing month<input type="month" name="period" value="${month}" required></label>
      </div>
      <label>Roster file (optional)<input id="school-file" type="file" accept=".csv,.tsv,.txt"></label>
      <label id="school-column-label" hidden>Name column<select id="school-column"></select></label>
      <label>Student names<textarea name="names" rows="5" placeholder="One name per line"></textarea></label>
      <p>Type or paste names, or load them from a file above. Saving adds new names to this class. You can also start with an empty class.</p>
      <button class="primary">Save class</button>
    </form></details>`;
}

async function readClassListFile(form) {
  const file = $("school-file").files[0];
  const picker = $("school-column");
  picker.required = false;
  $("school-column-label").hidden = true;
  form.elements.names.value = "";
  if (!file) return;
  const raw = await file.text();
  if (file.name.toLowerCase().endsWith(".txt")) {
    form.elements.names.value = raw;
    return;
  }
  const {columns} = await api("/api/roster/column", {csv: raw});
  picker.replaceChildren(new Option("Choose a column", ""), ...columns.map((name, i) =>
    new Option(name || "Column " + (i + 1), String(i))));
  picker.required = true;
  $("school-column-label").hidden = false;
}

async function fillClassNames(form) {
  const column = $("school-column").value;
  if (!column) {
    form.elements.names.value = "";
    return;
  }
  const csv = await $("school-file").files[0].text();
  const {names} = await api("/api/roster/column", {csv, column: Number(column)});
  form.elements.names.value = names.join("\n");
}

async function saveClassList(form) {
  const fields = new FormData(form);
  const result = await api("/api/roster/class", {
    title: fields.get("title"),
    period: fields.get("period"),
    names: fields.get("names").split(/\r?\n/),
  });
  await refresh();
  selectClass(result.class_id);
  $("panel").close();
  feedback("Class saved · " + result.added + " added · " + result.existing + " already listed.");
}

async function loadRoster() {
  rosterStudents = (await api("/api/roster/list", { class_id: classId }))
    .students;
  renderRoster();
}
function nameInputs(name = "") {
  let [english, korean = ""] = name.split(" · ");
  if (!korean && /[가-힣]/u.test(english)) {
    korean = english;
    english = "";
  }
  return (
    '<label>English name<input name="english" autocomplete="off" maxlength="45" value="' +
    esc(english) +
    '"></label>' +
    '<label>Korean name<input lang="ko" name="korean" autocomplete="off" maxlength="18" value="' +
    esc(korean) +
    '"></label>'
  );
}
function rosterRow(s) {
  const id = esc(s.person),
    name = esc(s.name);
  if (editingPerson === s.person) {
    return (
      '<form class="roster-row rename-form" data-id="' +
      id +
      '">' +
      nameInputs(s.name) +
      '<button class="primary">Save name</button><button type="button" data-manage="cancel">Cancel</button></form>'
    );
  }
  return (
    '<div class="roster-row"><strong>' +
    name +
    '</strong><div><button data-manage="rename" data-id="' +
    id +
    '">Rename</button> <button data-manage="' +
    (s.active ? "withdraw" : "restore") +
    '" data-id="' +
    id +
    '">' +
    (s.active ? "Remove" : "Restore") +
    "</button></div></div>"
  );
}
function renderRoster() {
  const inactive = rosterStudents.filter((s) => !s.active);
  $("content").innerHTML =
    header(activeClass().title + " · " + activeClass().days, "Students") +
    '<form id="new-student" class="new-student">' +
    nameInputs() +
    '<button class="primary">Add student</button></form>' +
    '<div class="roster-list">' +
    rosterStudents
      .filter((s) => s.active)
      .map(rosterRow)
      .join("") +
    "</div>" +
    (inactive.length
      ? '<details class="removed"><summary>Removed students (' +
        inactive.length +
        ")</summary>" +
        inactive.map(rosterRow).join("") +
        "</details>"
      : "") +
    '<div class="actions"><button data-manage="teacher">Back to Teacher</button></div><div role="status" id="panel-message"></div>';
}
async function rosterChange(kind, person, name) {
  await api("/api/roster/edit", { class_id: classId, kind, person, name });
  editingPerson = null;
  addId = null;
  await refresh();
  await loadRoster();
  feedback(
    {
      add: "Student added with a level-one Pokémon.",
      rename: "Name saved.",
      withdraw: "Removed from class. Their Pokémon and points are saved.",
      restore: "Student restored with their team.",
    }[kind],
  );
}
async function handleRosterButton(button) {
  const action = button.dataset.manage;
  if (action === "students") {
    editingPerson = null;
    addId = null;
    await loadRoster();
  }
  if (action === "teacher") {
    showSettings();
  }
  if (action === "rename" || action === "cancel") {
    editingPerson = action === "rename" ? button.dataset.id : null;
    renderRoster();
    const input = $("content").querySelector(".rename-form input");
    if (input) {
      input.closest("details")?.setAttribute("open", "");
      input.focus();
      input.select();
    }
  }
  if (action === "withdraw" || action === "restore")
    await rosterChange(action, button.dataset.id);
  if (action === "export") {
    const file = await api("/api/roster/export", { class_id: classId });
    const url = URL.createObjectURL(
      new Blob(["\uFEFF", file.csv], { type: "text/csv;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = file.period + " - Classroom roster.csv";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 20000);
  }
  if (action === "add-tab") {
    const id = Number($("available-class").value);
    await api("/api/tabs", { class_id: id, show: true });
    await refresh();
    selectClass(id);
    $("panel").close();
  }
  if (action === "hide-tab") {
    await api("/api/tabs", { class_id: classId, show: false });
    await refresh();
    selectClass(activeClass().id);
    $("panel").close();
  }
}
function renderTabSettings() {
  const available = state.available.filter(
    (c) => !state.classes.some((v) => v.id === c.id),
  );
  return (
    '<details class="settings-section"><summary>Class tabs</summary><div class="setting-row">' +
    (available.length
      ? '<select id="available-class" aria-label="Class to show">' +
        available
          .map(
            (c) =>
              '<option value="' +
              c.id +
              '">' +
              esc(periodLabel(c.period) + " · " + c.title + " · " + c.days) +
              "</option>",
          )
          .join("") +
        '</select><button data-manage="add-tab">Open class</button>'
      : "") +
    (state.classes.length > 1
      ? '<button data-manage="hide-tab">Hide this class tab</button>'
      : "") +
    "</div></details>"
  );
}
