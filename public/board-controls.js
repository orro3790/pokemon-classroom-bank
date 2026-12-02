"use strict";

const boardControls = (() => {
  const get = id => document.getElementById(id);
  let dismissOpen = null;

  function disclosure(trigger, panel, previewOnHover = false) {
    const wrap = panel.parentElement;
    let pinned = false, closeTimer;
    function close(restoreFocus = false) {
      clearTimeout(closeTimer);
      if (panel.hidden) return;
      pinned = false;
      panel.hidden = true;
      trigger.setAttribute("aria-expanded", "false");
      dismissOpen = null;
      if (restoreFocus) trigger.focus();
    }
    function open() {
      clearTimeout(closeTimer);
      if (!panel.hidden) return;
      dismissOpen?.();
      panel.hidden = false;
      trigger.setAttribute("aria-expanded", "true");
      dismissOpen = close;
    }
    trigger.addEventListener("click", () => {
      if (pinned) return close();
      open();
      pinned = true;
    });
    if (previewOnHover) {
      wrap.addEventListener("pointerenter", e => {
        if (e.pointerType === "mouse" && !dismissOpen) open();
        clearTimeout(closeTimer);
      });
      wrap.addEventListener("pointerleave", () => {
        if (!pinned && !panel.contains(document.activeElement)) closeTimer = setTimeout(close, 160);
      });
    }
    document.addEventListener("pointerdown", e => {
      if (!wrap.contains(e.target)) close();
    });
    wrap.addEventListener("focusout", e => {
      if (e.relatedTarget && !wrap.contains(e.relatedTarget)) close();
    });
    return close;
  }
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && dismissOpen) {
      e.preventDefault();
      dismissOpen(true);
    }
  });
  disclosure(get("radio-toggle"), get("radio-panel"), true);

  const {tracks, settings} = bankAudio;
  const station = () => tracks.findIndex(track => track.id === settings.station);
  function tune(step) {
    const next = (station() + step + tracks.length) % tracks.length;
    bankAudio.configure("station", tracks[next].id);
  }
  function renderRadio() {
    const index = station();
    get("radio-station").textContent = "Station " + (index + 1) + " / " + tracks.length;
    get("radio-title").textContent = tracks[index].title;
    get("radio-status").textContent = bankAudio.radioStatus();
    get("radio-volume").value = settings.music;
    const play = get("radio-play");
    const showPlay = settings.radioPaused || bankAudio.needsGesture();
    play.firstElementChild.className = "item-art " + (showPlay ? "art-play" : "art-pause");
    play.title = showPlay ? "Play radio" : "Pause radio";
    play.setAttribute("aria-label", play.title);
  }
  get("radio-prev").onclick = () => tune(-1);
  get("radio-next").onclick = () => tune(1);
  get("radio-play").onclick = () => {
    if (bankAudio.needsGesture()) bankAudio.startMusic();
    else bankAudio.configure("radioPaused", !settings.radioPaused);
  };
  get("radio-volume").oninput = e => bankAudio.configure("music", Number(e.target.value));
  document.addEventListener("bank-audio-change", renderRadio);
  renderRadio();
  const tabs = get("tabs"), rail = get("class-rail");
  const prev = get("classes-prev"), next = get("classes-next");
  let selectedId, drag, suppressClick = false;

  function scrollButtons() {
    prev.disabled = tabs.scrollLeft <= 1;
    next.disabled = tabs.scrollLeft + tabs.clientWidth >= tabs.scrollWidth - 1;
  }
  function syncTabs() {
    const buttons = [...tabs.children];
    const padding = tabs.offsetWidth - tabs.clientWidth + parseFloat(getComputedStyle(tabs).paddingInlineStart) * 2;
    const gaps = Math.max(0, buttons.length - 1) * parseFloat(getComputedStyle(tabs).columnGap);
    const total = buttons.reduce((width, b) => width + b.getBoundingClientRect().width, padding + gaps);
    prev.hidden = next.hidden = total <= rail.clientWidth + 1;
    const selected = tabs.querySelector('[aria-current="true"]');
    if (selected && selected.dataset.class !== selectedId) {
      selectedId = selected.dataset.class;
      const box = selected.getBoundingClientRect(), view = tabs.getBoundingClientRect();
      if (box.left < view.left) tabs.scrollLeft += box.left - view.left;
      else if (box.right > view.right) tabs.scrollLeft += box.right - view.right;
    }
    scrollButtons();
  }
  function slide(direction) {
    const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
    tabs.scrollBy({left: direction * tabs.clientWidth * .8, behavior: reducedMotion ? "instant" : "smooth"});
  }
  prev.onclick = () => slide(-1);
  next.onclick = () => slide(1);
  tabs.addEventListener("scroll", scrollButtons, {passive: true});
  new ResizeObserver(syncTabs).observe(rail);
  document.fonts.ready.then(syncTabs);

  // Touch uses native panning. Mouse users can grab anywhere, including on a tab.
  tabs.addEventListener("pointerdown", e => {
    suppressClick = false;
    if (e.pointerType !== "mouse" || e.button !== 0 || prev.hidden) return;
    drag = {id: e.pointerId, x: e.clientX, left: tabs.scrollLeft, moved: false};
  });
  tabs.addEventListener("pointermove", e => {
    if (e.pointerId !== drag?.id) return;
    const dx = e.clientX - drag.x;
    if (!drag.moved && Math.abs(dx) < 5) return;
    if (!drag.moved) {
      drag.moved = true;
      tabs.setPointerCapture(e.pointerId);
      tabs.classList.add("dragging");
    }
    tabs.scrollLeft = drag.left - dx;
  });
  function finishDrag(e) {
    if (drag?.id !== e.pointerId) return;
    suppressClick = drag.moved;
    drag = null;
    tabs.classList.remove("dragging");
    if (tabs.hasPointerCapture(e.pointerId)) tabs.releasePointerCapture(e.pointerId);
  }
  window.addEventListener("pointerup", finishDrag);
  tabs.addEventListener("pointercancel", finishDrag);
  tabs.addEventListener("lostpointercapture", finishDrag);
  tabs.addEventListener("click", e => {
    if (suppressClick && e.detail) {
      e.preventDefault();
      e.stopImmediatePropagation();
      suppressClick = false;
    }
  }, true);
  tabs.addEventListener("keydown", e => {
    const button = e.target.closest("[data-class]");
    if (!button) return;
    const target = {ArrowRight: button.nextElementSibling, ArrowLeft: button.previousElementSibling,
      Home: tabs.firstElementChild, End: tabs.lastElementChild}[e.key];
    if (target) {
      e.preventDefault();
      target.focus();
    }
  });
  return {syncTabs};
})();
