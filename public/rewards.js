"use strict";

// EBC's student interface uses a colored face, a darker lower edge and a small highlight.
const reasonIcons = {
  "good-job": '<path fill="#e5a500" d="m16 3 4.4 7.7 8.8 2-6.1 7 .8 8.5-7.9-3.9-8 3.9.9-8.5-6.1-7 8.8-2z"/><path fill="#ffc800" d="m16 1 4.4 7.7 8.8 2-6.1 7 .8 8.5-7.9-3.9-8 3.9.9-8.5-6.1-7 8.8-2z"/><path fill="#ffeb82" d="m15.8 5.7-2.2 5.1-5.2.9 6.7.7z"/>',
  participation: '<g fill="#0b92ce" transform="translate(0 2)"><path id="hand" d="M9 17V8a2 2 0 0 1 4 0v6h1V5a2 2 0 0 1 4 0v9h1V6a2 2 0 0 1 4 0v9h1V9a2 2 0 0 1 4 0v10c0 7-4 11-10 11-4 0-6-2-8-5l-6-8c-2-3 1-5 3-3z"/></g><use href="#hand" fill="#1cb0f6"/><path d="M14 18c3-2 6-2 9-1" fill="none" stroke="#78dbff" stroke-width="2" stroke-linecap="round"/>',
  "speaking-english": '<path fill="#6824d4" d="M3 8a5 5 0 0 1 5-5h16a5 5 0 0 1 5 5v12a5 5 0 0 1-5 5H13l-7 5v-6a5 5 0 0 1-3-4z"/><path fill="#aa61ff" d="M3 7a5 5 0 0 1 5-5h16a5 5 0 0 1 5 5v11a5 5 0 0 1-5 5H12l-6 4v-5a5 5 0 0 1-3-4z"/><path d="M9 10h14M9 15h9" stroke="white" stroke-width="2.5" stroke-linecap="round"/>',
  "not-listening": `<path fill="#c67f42" d="M17 2C10 2 6 7 6 13c0 4 2 6 4 9l2 5c1 3 3 4 6 4 4 0 6-3 6-6 0-4 4-6 4-12C28 6 24 2 17 2Z"/>
    <path fill="#ffd09b" d="M17 2C10 2 6 7 6 13c0 4 2 6 4 9l2 4c1 2 3 3 5 3 3 0 5-2 5-5 0-5 4-7 4-12 0-6-3-10-9-10Z"/>
    <g fill="none" stroke-linecap="round">
      <path stroke="#ac6739" stroke-width="2.5" d="M11 13a6 6 0 0 1 12 0c0 5-5 5-6 10m-2-7c2-1 4 0 4 2"/>
      <path stroke="white" stroke-width="6" d="M4 27 27 4"/>
      <path stroke="#ff4b4b" stroke-width="3.5" d="M4 27 27 4"/>
    </g>`,
  "bad-attitude": `<circle cx="16" cy="17" r="14" fill="#e5a500"/>
    <circle cx="16" cy="15" r="13" fill="#ffc800"/>
    <path d="M7 10q2-5 8-5" fill="none" stroke="#ffeb82" stroke-width="2.5" stroke-linecap="round"/>
    <g fill="#593a20"><circle cx="11" cy="13" r="1.8"/><circle cx="21" cy="13" r="1.8"/></g>
    <path d="M10.5 22q5.5-7 11 0" fill="none" stroke="#593a20" stroke-width="2.8" stroke-linecap="round"/>`,
  "too-much-korean": `<path fill="#0b92ce" d="M3 9a6 6 0 0 1 6-6h14a6 6 0 0 1 6 6v10a6 6 0 0 1-6 6h-3l-7 5v-5H9a6 6 0 0 1-6-6Z"/>
    <rect x="3" y="2" width="26" height="21" rx="6" fill="#1cb0f6"/>
    <text x="16" y="19" text-anchor="middle" font-family="NanumSquareRound, sans-serif" font-weight="800" font-size="16" fill="white">한</text>`,
};

function pointSign(delta) {
  return (delta < 0 ? "−" : "+") + Math.abs(delta);
}

function pointUnit(delta) {
  return Math.abs(delta) === 1 ? "point" : "points";
}

function pointBadge(delta) {
  return '<strong class="point-sign">' + pointSign(delta) + "</strong>";
}

function pointButtons() {
  const buttons = Object.entries(state.point_reasons).map(([id, { label, delta }]) => {
    const icon = reasonIcons[id];
    const art = icon
      ? '<svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">' + icon + "</svg>"
      : "";
    const amount = Math.abs(delta) === 1 ? "one" : Math.abs(delta);
    return `<button class="point-button" data-act="point" data-reason="${esc(id)}" data-delta="${delta}"
      aria-label="${esc(label)}, ${delta > 0 ? "add" : "subtract"} ${amount} ${pointUnit(delta)}">
      ${art}<span>${esc(label)}</span>${pointBadge(delta)}</button>`;
  });
  return '<div class="point-buttons" role="group" aria-label="Classroom points">' + buttons.join("") + "</div>";
}

function updateGroupPointButton() {
  const reason = state.point_reasons[$("group-reason").value];
  const button = $("award-group");
  button.innerHTML = pointBadge(reason.delta) + " " + pointUnit(reason.delta) + " each";
  button.dataset.delta = reason.delta;
}
