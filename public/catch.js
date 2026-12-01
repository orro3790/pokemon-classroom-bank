"use strict";

// Each frame is a Blender render of the same hinged 3D model.
function spinBall(ball) {
  const frames = Array.from({ length: 40 }, (_, i) => ({
    backgroundPosition:
      ((i % 8) / 7) * 100 + "% " + (Math.floor(i / 8) / 4) * 100 + "%",
    easing: "steps(1, end)",
  }));
  return ball.animate(frames, { duration: 1180, fill: "both" });
}

async function loadImage(url) {
  const image = new Image();
  image.src = url;
  await image.decode();
}

async function runCarousel(pet, stage) {
  const strip = stage.querySelector(".reel");
  const speciesIds = Object.keys(catalog);
  const decoy = () => ({
    species_id: speciesIds[Math.floor(Math.random() * speciesIds.length)],
    shiny: 0,
  });
  const cards = reduced.matches
    ? [pet]
    : [...Array.from({ length: 9 }, decoy), pet, decoy(), decoy()];
  const landing = cards.indexOf(pet);
  strip.innerHTML = cards
    .map(
      (p, i) =>
        '<div class="reel-card' +
        (i === landing ? " landing" : "") +
        '">' +
        sprite(p, false, true) +
        "</div>",
    )
    .join("");
  await Promise.all(
    [...strip.querySelectorAll("img")].map((img) => img.decode()),
  );
  const center = (i) => "translateX(-" + ((i + 0.5) / cards.length) * 100 + "%)";
  const stop = center(landing);
  strip.style.transform = stop;
  if (reduced.matches) return;
  stage.dataset.phase = "roll";
  const motion = strip.animate(
    [{ transform: center(1) }, { transform: stop }],
    {
      duration: 1650,
      easing: "cubic-bezier(.22,.53,.2,1)",
    },
  );
  await motion.finished;
}

function beginCatch(request) {
  localStorage.setItem("fc-pending", JSON.stringify(request));
  return catchShow(request);
}

async function catchShow(request) {
  const demo = !request,
    stage = $("stage"),
    draw = $("draw");
  $("draw-label").textContent = demo
    ? "Shiny preview"
    : student()?.name + " · Slot " + request.slot;
  $("cue").textContent = "";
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
    const pet = result.pet;
    // The server has already chosen and committed this exact Pokémon.
    await Promise.all([
      loadImage("/art/ball-spin.png"),
      loadImage(art(pet, "png")),
    ]);
    if (!reduced.matches) spin = spinBall(stage.querySelector(".ball-film"));
    await wait(reduced.matches ? 260 : 820);
    stage.dataset.phase = "burst";
    await wait(reduced.matches ? 0 : 210);
    await runCarousel(pet, stage);
    stage.dataset.phase = "guess";
    $("cue").textContent = "Who’s hiding?";
    await wait(1050);
    stage.classList.toggle("shiny", Boolean(pet.shiny));
    stage.dataset.phase = "reveal";
    $("cue").textContent = pet.shiny ? "✦ Shiny Pokémon! ✦" : "Caught!";
    $("winner").textContent = species(pet).name;
    $("done").textContent = demo ? "Close preview" : "Keep Pokémon";
    $("done").hidden = false;
    if (!demo && !result.rerolled) {
      $("reroll").hidden = false;
      $("reroll").onclick = () =>
        run(() => beginCatch({ ...request, kind: "reroll" }));
    }
    $("done").focus();
  } catch (error) {
    draw.close();
    if (error.status === 400) localStorage.removeItem("fc-pending");
    if (!demo && localStorage.getItem("fc-pending"))
      throw new Error("Catch interrupted. Reload to resume this Poké Ball.");
    throw error;
  } finally {
    spin?.cancel();
  }
}
