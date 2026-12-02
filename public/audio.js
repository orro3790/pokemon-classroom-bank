"use strict";

const bankAudio = (() => {
  const tracks = [
    { id: "550079", title: "Gaming Game Video Game Music" },
    { id: "482380", title: "Game Gaming Video Game Music" },
    { id: "377647", title: "Game Gaming Minecraft Background Music" },
  ];
  const defaults = { music: 34, effects: 64, musicMuted: false, effectsMuted: false, allMuted: false, station: tracks[0].id, radioPaused: false };
  let saved;
  try { saved = JSON.parse(localStorage.getItem("bank-audio")); } catch {}
  const settings = { ...defaults, ...saved };
  if (!tracks.some(track => track.id === settings.station)) settings.station = tracks[0].id;
  let ctx, music, effects, player, scene = "title", currentTrack;
  let inCatch = false, generation = 0;
  let hoverBuffer, hoverVoice;
  const sounds = new Map(), playing = new Set();
  const level = name => settings.allMuted || settings[name + "Muted"] ? 0 : (settings[name] / 100) ** 1.5;

  function gains() {
    if (!ctx) return;
    const volume = level("music") * (inCatch ? .22 : scene === "board" ? .63 : 1);
    music.gain.cancelScheduledValues(ctx.currentTime);
    if (volume) music.gain.setTargetAtTime(volume, ctx.currentTime, .045);
    else music.gain.setValueAtTime(0, ctx.currentTime);
    effects.gain.value = level("effects");
  }
  const notify = () => document.dispatchEvent(new Event("bank-audio-change"));
  function radioStatus() {
    if (settings.allMuted) return "All muted";
    if (!level("music")) return "Music muted";
    if (settings.radioPaused) return "Paused";
    if (!player || ctx.state !== "running") return "Ready";
    if (player.error) return "Unavailable";
    return player.paused || player.readyState < 3 ? "Ready" : "Playing";
  }
  function updateMusic() {
    if (!ctx) return;
    gains();
    if (!level("music") || document.hidden || (scene === "board" && settings.radioPaused)) { player.pause(); return; }
    const track = scene === "board" ? "radio-" + settings.station : "title";
    if (currentTrack !== track) {
      player.src = "audio/" + track + ".ogg";
      currentTrack = track;
    }
    if (player.paused) player.play().catch(notify);
  }
  function setScene(value) {
    scene = value;
    updateMusic();
    warm();
  }
  function buffer(url) {
    if (!sounds.has(url)) {
      const pending = fetch(url, {signal: AbortSignal.timeout(3500)})
        .then(r => { if (!r.ok) throw Error(); return r.arrayBuffer(); })
        .then(bytes => ctx.decodeAudioData(bytes))
        .catch(() => { sounds.delete(url); return null; });
      sounds.set(url, pending);
    }
    return sounds.get(url);
  }
  function warm() {
    if (ctx && level("effects") && !hoverBuffer)
      buffer("audio/hover.ogg").then(data => { hoverBuffer = data; });
    if (ctx && inCatch && level("effects"))
      for (const cue of ["flare", "reel", "victory"]) buffer("audio/" + cue + ".ogg");
  }
  function unlock(event) {
    if (!event.isTrusted || (event.type !== "click" && event.target.closest?.("#splash-mute"))) return;
    if (!ctx) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      ctx = new Audio();
      music = ctx.createGain(); music.gain.value = 0; music.connect(ctx.destination);
      effects = ctx.createGain(); effects.connect(ctx.destination);
      player = new window.Audio();
      player.loop = true;
      for (const event of ["playing", "pause", "waiting", "error"]) player.addEventListener(event, notify);
      ctx.addEventListener("statechange", notify);
      ctx.createMediaElementSource(player).connect(music);
    }
    if (ctx.state !== "running") ctx.resume().catch(() => {});
    updateMusic();
    warm();
  }
  document.addEventListener("pointerdown", unlock, {capture: true});
  document.addEventListener("keydown", unlock, {capture: true});
  document.addEventListener("visibilitychange", () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend().catch(() => {});
    else if (navigator.userActivation.hasBeenActive) ctx.resume().catch(() => {});
    updateMusic();
  });
  function configure(key, value) {
    settings[key] = value;
    try { localStorage.setItem("bank-audio", JSON.stringify(settings)); } catch {}
    updateMusic();
    warm();
    notify();
  }
  function startSource(source, bus, at) {
    source.connect(bus).connect(effects);
    playing.add(source);
    source.onended = () => { playing.delete(source); source.disconnect(); bus.disconnect(); };
    source.start(at);
  }
  function play(data, at, gain, rate = 1) {
    if (!data || !level("effects") || document.hidden) return;
    const source = ctx.createBufferSource(), bus = ctx.createGain();
    source.buffer = data;
    source.playbackRate.value = rate;
    bus.gain.value = gain;
    startSource(source, bus, at);
    return {source, bus};
  }
  function hover() {
    if (!hoverBuffer || !level("effects") || document.hidden || ctx.state !== "running") return;
    const now = ctx.currentTime;
    if (hoverVoice) {
      hoverVoice.bus.gain.setTargetAtTime(0, now, .002);
      hoverVoice.source.stop(now + .008);
    }
    hoverVoice = play(hoverBuffer, now, .10);
  }
  function stopCall() {
    generation++;
    for (const source of playing) source.stop();
    playing.clear();
    inCatch = false;
    gains();
  }
  function begin() {
    stopCall();
    inCatch = true;
    gains();
    warm();
  }
  async function cue(name, gain, maxDelay = .20) {
    if (!ctx || !level("effects")) return;
    const token = generation, target = ctx.currentTime;
    const data = await buffer("audio/" + name + ".ogg");
    if (token === generation && ctx.currentTime - target < maxDelay) play(data, ctx.currentTime, gain);
  }
  async function reel(times) {
    if (!ctx || !level("effects")) return;
    const token = generation, start = ctx.currentTime;
    const data = await buffer("audio/reel.ogg");
    if (token !== generation) return;
    times.forEach((ms, index) => {
      // Voice fewer clicks than silhouettes at full speed. Each final stop is audible.
      if (index < 22 && index % 3 !== 0) return;
      const at = start + ms / 1000;
      if (at >= ctx.currentTime - .025) play(data, at, index < 22 ? .15 : .21, .94 + .08 * Math.random());
    });
  }
  function call(id, at) {
    const source = ctx.createOscillator(), bus = ctx.createGain();
    const pitch = 225 * 2 ** ((id % 19) / 12);
    const length = .23 + (id % 5) * .024;
    source.type = id % 3 ? "sine" : "triangle";
    source.frequency.setValueCurveAtTime(new Float32Array([
      pitch, pitch * 1.16, pitch * 1.45, pitch * 1.31, pitch * (id % 2 ? 1.15 : .82)
    ]), at, length);
    bus.gain.setValueCurveAtTime(new Float32Array([0,.037,.09,.065,.076,.034,0]), at, length);
    startSource(source, bus, at); source.stop(at + length + .01);
  }
  function prepareCall(id, cleared) {
    if (ctx && level("effects") && cleared?.[id])
      return buffer("cries/" + id + ".ogg?v=" + cleared[id]);
    return null;
  }
  async function reveal(pet, cleared) {
    if (!ctx || !level("effects")) return;
    const token = generation, at = ctx.currentTime + 1.65, id = pet.species_id;
    cue("victory", .72, .55);
    const recording = await prepareCall(id, cleared);
    if (token !== generation || !level("effects") || document.hidden) return;
    if (recording) play(recording, Math.max(at, ctx.currentTime), .8);
    else call(id, Math.max(at, ctx.currentTime));
  }
  function setAllMuted(value, event) {
    configure("allMuted", value);
    if (!value && !ctx && event) unlock(event);
  }
  return {
    tracks, radioStatus, settings, configure, setAllMuted, setScene, begin, reel, prepareCall, reveal, stopCall,
    capsule: () => cue("flare", .79),
    hover,
    keep: () => cue("keep", .54, .75),
    openTeam: () => cue("modal-open", .82, .75),
    submit: () => cue("submit", .82, .75),
    points: delta => cue(delta > 0 ? "coin" : "loss", .81, .75),
  };
})();
