"use strict";
let revealedChanges = null;

function spinBall(ball) {
  const frames = Array.from({ length: 40 }, (_, i) => ({
    backgroundPosition: (i % 8) / 7 * 100 + "% " + Math.floor(i / 8) / 4 * 100 + "%",
    easing: "steps(1, end)",
  }));
  return ball.animate(frames, {duration: 1180, fill: "both"});
}

async function runCarousel(pet, stage) {
  const strip = stage.querySelector(".reel");
  const intervals = reduced.matches ? [] : [
    ...Array(18).fill(42), ...Array(6).fill(55), 70, 90, 120, 155, 215, 300
  ];
  const start = intervals.length ? 3 : 0, landing = start + intervals.length;
  const count = intervals.length ? landing + 4 : 1;
  const silhouettes = Array.from({length: 64}, (_, i) => i);
  for (let i = silhouettes.length - 1; i > 0; i--) {
    const pick = Math.floor(Math.random() * (i + 1));
    [silhouettes[i], silhouettes[pick]] = [silhouettes[pick], silhouettes[i]];
  }
  const winner = new Image();
  winner.className = "pet";
  winner.alt = "";
  winner.src = art(pet, "png");
  strip.replaceChildren(...Array.from({length: count}, (_, i) => {
    const card = document.createElement("div");
    card.className = "reel-card";
    if (i === landing) {
      card.classList.add("landing");
      card.append(winner);
    } else {
      const shadow = document.createElement("span"), cell = silhouettes[i];
      shadow.className = "reel-shadow";
      shadow.style.backgroundPosition = (cell % 8) / 7 * 100 + "% " + Math.floor(cell / 8) / 7 * 100 + "%";
      card.append(shadow);
    }
    return card;
  }));
  const center = index => "translateX(-" + (index + .5) / count * 100 + "%)";
  strip.style.transform = center(landing);
  await Promise.race([winner.decode().catch(() => {}), wait(400)]);
  if (!intervals.length) return;
  const times = [0];
  for (const step of intervals) times.push(times[times.length - 1] + step);
  const duration = times[times.length - 1];
  stage.dataset.phase = "roll";
  const motion = strip.animate(times.map((ms, i) => ({
    offset: ms / duration, transform: center(start + i)
  })), {duration, easing: "linear"});
  bankAudio.reel(times);
  await motion.finished;
}

function beginCatch(request) {
  localStorage.setItem(teacherKey("fc-pending"), JSON.stringify(request));
  return catchShow(request);
}

async function catchShow(request) {
  revealedChanges = null;
  const demo = !request,
    stage = $("stage"),
    draw = $("draw");
  $("draw-label").textContent = demo
    ? "Shiny preview"
    : student()?.name + " · Slot " + request.slot;
  $("cue").textContent = "";
  bankAudio.begin();
  if (!reduced.matches) {
    const atlas = new Image();
    atlas.src = "art/reel-silhouettes.webp";
  }
  $("winner-facts").replaceChildren();
  $("winner").textContent = "";
  $("done").hidden = true;
  $("reroll").hidden = true;
  $("reroll").onclick = null;
  stage.classList.remove("shiny");
  stage.dataset.phase = "open";
  stage.querySelector(".reel").replaceChildren();
  if (!draw.open) draw.showModal();
  let spin;
  try {
    const result = demo
      ? { pet: { species_id: 25, shiny: 1 } }
      : await api("/api/action", request);
    revealedChanges = result;
    const pet = result.pet;
    bankAudio.prepareCall(pet.species_id, state.cries);
    // The server has already chosen and committed this exact Pokémon.
    if (!reduced.matches) spin = spinBall(stage.querySelector(".ball-film"));
    await wait(reduced.matches ? 260 : 820);
    stage.dataset.phase = "burst";
    bankAudio.capsule();
    await wait(reduced.matches ? 0 : 280);
    await runCarousel(pet, stage);
    stage.dataset.phase = "guess";
    $("cue").textContent = "Who’s hiding?";
    await wait(reduced.matches ? 170 : 430);
    stage.classList.toggle("shiny", Boolean(pet.shiny));
    stage.dataset.phase = "reveal";
    $("cue").textContent = "Caught!";
    $("winner").textContent = species(pet).name;
    $("winner-facts").innerHTML = speciesFacts(pet);
    const portrait = stage.querySelector(".landing img");
    if (portrait) portrait.alt = species(pet).name;
    bankAudio.reveal(pet, state.cries);
    $("done").textContent = demo ? "Close preview" : "Keep Pokémon";
    $("done").hidden = false;
    if (!demo && !result.rerolled) {
      $("reroll").hidden = false;
      $("reroll").onclick = () =>
        run(() => beginCatch({ ...request, kind: "reroll" }));
    }
    $("done").focus();
  } catch (error) {
    bankAudio.stopCall();
    draw.close();
    if (error.status === 400) localStorage.removeItem(teacherKey("fc-pending"));
    if (!demo && localStorage.getItem(teacherKey("fc-pending")))
      throw new Error("Catch interrupted. Reload to resume this Poké Ball.");
    throw error;
  } finally {
    spin?.cancel();
  }
}
