// Keep navigation and the local video independent of the download flow.
(() => {
  const header = document.querySelector(".site-header");
  const nav = document.querySelector("#navigation");
  const menu = document.querySelector("#menu");
  const compact = matchMedia("(max-width: 760px)");
  function toggleMenu(open) {
    menu.setAttribute("aria-expanded", String(open));
    menu.setAttribute("aria-label", open ? "메뉴 닫기" : "메뉴 열기");
    nav.hidden = compact.matches && !open;
  }
  function sizeMenu() {
    menu.hidden = !compact.matches;
    toggleMenu(false);
  }
  sizeMenu();
  compact.addEventListener("change", sizeMenu);
  menu.addEventListener("click", () => {
    toggleMenu(nav.hidden);
    if (!nav.hidden) nav.querySelector("a").focus({ preventScroll: true });
  });
  document.addEventListener("click", event => {
    if (compact.matches && !nav.hidden && !menu.contains(event.target)) toggleMenu(false);
  });
  document.addEventListener("focusin", event => {
    if (compact.matches && !nav.hidden && !header.contains(event.target)) toggleMenu(false);
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && compact.matches && !nav.hidden) {
      toggleMenu(false);
      menu.focus();
    }
  });

  const features = document.querySelector("#features");
  const list = features.querySelector(".feature-tabs");
  const tabs = [...list.querySelectorAll("a")];
  const panels = tabs.map(link => document.querySelector(link.hash));
  function select(index) {
    tabs.forEach((tab, i) => {
      tab.setAttribute("aria-selected", String(i === index));
      tab.tabIndex = i === index ? 0 : -1;
      panels[i].hidden = i !== index;
    });
  }
  list.setAttribute("role", "tablist");
  tabs.forEach((tab, i) => {
    tab.setAttribute("role", "tab");
    tab.setAttribute("aria-controls", panels[i].id);
    panels[i].setAttribute("role", "tabpanel");
    panels[i].setAttribute("aria-labelledby", tab.id);
    tab.addEventListener("click", event => {
      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      select(i);
      if (location.hash !== tab.hash) history.replaceState(history.state, "", tab.hash);
      if (Math.abs(features.getBoundingClientRect().top - header.offsetHeight) > 10) {
        features.scrollIntoView();
      }
    });
  });
  list.addEventListener("keydown", event => {
    const current = tabs.indexOf(event.target);
    if (current < 0) return;
    const delta = matchMedia("(max-width: 760px)").matches ? 2 : 1;
    const steps = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -delta, ArrowDown: delta };
    let next = current;
    if (event.key === "Home") next = 0;
    else if (event.key === "End") next = tabs.length - 1;
    else if (event.key in steps) next = (current + steps[event.key] + tabs.length) % tabs.length;
    else if (event.key !== " ") return;
    event.preventDefault();
    tabs[next].focus();
    tabs[next].click();
  });
  function selectLink() {
    const index = tabs.findIndex(tab => location.hash === tab.hash);
    if (index >= 0) {
      select(index);
      // A directly opened panel needs room for the (possibly two-row)
      // tab selector in addition to the fixed header's scroll padding.
      panels[index].style.scrollMarginTop = list.offsetHeight + "px";
      features.scrollIntoView({ behavior: "instant" });
    }
  }
  select(0);
  selectLink();
  addEventListener("hashchange", selectLink);

  const sections = [...document.querySelectorAll("main > section")];
  const links = [...header.querySelectorAll('a:not(.brand)')];
  let current;
  function updateNav() {
    header.classList.toggle("scrolled", scrollY > 12);
    const bottom = scrollY + innerHeight >= document.documentElement.scrollHeight - 1;
    const edge = header.offsetHeight + 80;
    const visible = bottom ? sections.at(-1) : sections.findLast(section => section.getBoundingClientRect().top <= edge);
    if (visible === current) return;
    current = visible;
    for (const link of links) {
      if (link.hash === "#" + visible?.id) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    }
  }
  updateNav();
  addEventListener("scroll", updateNav, { passive: true });
  addEventListener("resize", updateNav);

  const selected = () => document.querySelector('input[name="platform"]:checked').value;
  function alignGuide() {
    document.querySelector("#install-" + selected()).open = true;
  }
  alignGuide();
  document.querySelector("#platforms").addEventListener("change", alignGuide);

  const modal = document.querySelector("#cinema");
  const video = modal.querySelector("video");
  const warning = modal.querySelector(".video-error");
  const chapters = [...modal.querySelectorAll("[data-start]")];
  let active;
  function markScene(time) {
    const next = chapters.findLast(button => Number(button.dataset.start) <= time);
    if (active === next) return;
    active?.removeAttribute("aria-current");
    next?.setAttribute("aria-current", "true");
    active = next;
  }
  function playScene(time) {
    warning.hidden = true;
    if (!video.poster) video.poster = video.dataset.poster;
    video.currentTime = time;
    markScene(time);
    video.play().catch(error => {
      if (modal.open && error.name !== "AbortError") warning.hidden = false;
    });
  }
  document.querySelectorAll("a[data-scene]").forEach(link => {
    link.addEventListener("click", event => {
      if (!modal.showModal || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      modal.showModal();
      playScene(Number(link.dataset.scene));
    });
  });
  chapters.forEach(button => button.addEventListener("click", () => playScene(Number(button.dataset.start))));
  video.addEventListener("timeupdate", () => markScene(video.currentTime));
  video.addEventListener("error", () => { warning.hidden = false; });
  modal.querySelector("#movie-close").addEventListener("click", () => modal.close());
  modal.addEventListener("click", event => {
    if (event.target !== modal) return;
    const rect = modal.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX >= rect.right ||
        event.clientY < rect.top || event.clientY >= rect.bottom) modal.close();
  });
  modal.addEventListener("close", () => video.pause());
})();
