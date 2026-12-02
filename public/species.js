"use strict";

// Simple classroom pictograms, drawn in a 24-unit square.
const typeMarks = {
  Normal: ["#c6c5ce", "M5 12a7 7 0 1 0 14 0a7 7 0 1 0-14 0Z"],
  Fighting: ["#ff7961", "m4 15 4-5 2 1 3-6 2 1-1 5 3-4 2 2-2 6-6 5Z"],
  Flying: ["#88bcff", "M3 17Q7 4 21 4l-5 6-5 1 3 1-6 6Z"],
  Poison: ["#cf86ff", "M6 15a8 8 0 1 1 12 0l-2 1v3H8v-3ZM9 10h1m4 0h1"],
  Ground: ["#f0b66a", "m2 18 8-12 3 6 3-3 6 9ZM7 16l3-5"],
  Rock: ["#dfbd67", "m3 16 4-9 8-3 6 8-4 7H6Zm4-9 5 5 9 0m-9 0 5 7"],
  Bug: ["#a9db31", "M6 14a6 7 0 1 0 12 0a6 7 0 1 0-12 0ZM8 7 6 3m10 4 2-4m-6 5v11M3 12l3 1m12 0 3-1"],
  Ghost: ["#ac91fa", "M4 20v-8a8 8 0 0 1 16 0v8l-4-3-4 3-4-3ZM8 11h1m5 0h1"],
  Steel: ["#abd1dc", "m3 12 4-7h10l4 7-4 7H7Zm6 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0Z"],
  Fire: ["#ff8243", "M12 2c2 6 8 8 7 13a7 7 0 0 1-14-1c0-3 3-6 5-8l1 5Z"],
  Water: ["#31baff", "M12 2Q4 12 5 15a7 7 0 0 0 14 0Q19 12 12 2ZM8 15q0 3 3 3"],
  Grass: ["#65d94f", "M4 17Q3 6 20 4q0 15-13 15Zm2 0 9-9"],
  Electric: ["#ffd336", "m14 2-9 12h6l-2 8 11-14h-7Z"],
  Psychic: ["#ff80b5", "M2 12Q12-1 22 12Q12 25 2 12Zm7 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0Z"],
  Ice: ["#54def5", "M12 2v20M3 7l18 10M3 17 21 7M9 4l3 3 3-3M9 20l3-3 3 3"],
  Dragon: ["#9088ff", "m3 18 5-7-1-7 5 4 5-5-1 7 5 4-5 4-4-2-5 4Zm12-6h1"],
  Dark: ["#aa9cb9", "M17 3a9 9 0 1 0 4 14Q7 19 17 3Z"],
  Fairy: ["#ffa6e3", "m12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3Z"]
};
function emblem(name) {
  return `<span class="detail-emblem emblem-${name}" aria-hidden="true"></span>`;
}
function statIcon(icon, label, value) {
  return `<span class="stat" title="${label}">${emblem(icon)}<span class="sr-only">${label} </span><b>${value}</b></span>`;
}
function statusBadge(label) {
  const key = label.toLowerCase();
  return `<span class="status-badge status-${key}">${emblem(key)}${label}</span>`;
}
function speciesFacts(pet) {
  const info = species(pet);
  const types = info.types.map(name => {
    const [color, path] = typeMarks[name];
    return `<span class="type-mark" style="--type-color:${color}"><svg aria-hidden="true" viewBox="0 0 24 24"><path d="${path}"/></svg>${esc(name)}</span>`;
  }).join("");
  const category = info.mythical ? "Mythical" : info.legendary ? "Legendary" : "Standard";
  return `<div class="facts"><div class="fact-badges">${types}${statusBadge(category)}${pet.shiny ? statusBadge("Shiny") : ""}</div>
    <div class="base-stats">${statIcon("sword", "Base Attack", info.attack)}${statIcon("shield", "Base Defense", info.defense)}</div></div>`;
}
