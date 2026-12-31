// Native links in the HTML work without scripts, storage or a GitHub session.
// A public build ID controls the comparison notice only, never a file URL.
(() => {
  const installed = new URLSearchParams(location.search).get("windows");
  const published = document.querySelector("#windows-build").textContent.trim();
  const valid = id => /^[a-f0-9]{10,40}$/.test(id);
  if (valid(installed) && valid(published)) {
    const notice = document.querySelector("#build-check");
    notice.textContent = installed === published
      ? "현재 Windows 배포판을 사용 중입니다. 다시 설치할 필요가 없습니다."
      : `설치된 빌드 ${installed} · 배포 빌드 ${published} — 버전이 다릅니다. 앱에 업데이트 메뉴가 없는 경우에만 Windows 설치 파일을 직접 받으세요.`;
    document.querySelector("#update-help").hidden = installed === published;
    notice.hidden = false;
  }

  const os = navigator.platform || "";
  const preferred = valid(installed) || /^Win/.test(os) ? "windows"
    : /^Mac/.test(os) && !(navigator.maxTouchPoints > 1) ? "mac" : null;
  for (const platform of ["windows", "mac"]) {
    const link = document.querySelector("#download-" + platform);
    const guide = document.querySelector("#install-" + platform);
    if (!link?.href || !link.download) {
      if (preferred === platform && guide) guide.open = true;
      continue;
    }
    const digest = new URL(link.href).searchParams.get("v");
    document.querySelector("#hash-" + platform).textContent = digest;
    link.addEventListener("click", () => { guide.open = true; });
    if (preferred === platform) {
      link.classList.add("recommended");
      guide.open = true;
      const quick = document.querySelector("#quick-download");
      quick.href = link.href;
      quick.download = link.download;
      quick.querySelector("span").textContent = platform === "mac" ? "Mac 받기" : "Windows 받기";
    }
  }
  document.querySelector(".package-checksums").hidden = false;
})();
