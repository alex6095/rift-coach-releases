const artifacts = {
  windows: {
    label: "Windows 설치 파일",
    hint: "Windows 업데이트는 경기 후 앱을 닫고 새 설치 파일을 실행하세요. 설정과 복기 기록은 유지됩니다.",
    name: "RiftCoach-Setup.exe",
    type: "application/octet-stream",
    magic: [0x4d, 0x5a],
  },
  mac: {
    label: "Mac ZIP 파일",
    hint: "Apple Silicon용 베타입니다. ZIP을 풀고 Rift Coach를 응용 프로그램 폴더로 옮기세요.",
    name: "RiftCoach-macOS-arm64.zip",
    type: "application/zip",
    magic: [0x50, 0x4b, 0x03, 0x04],
  },
};

const saltBytes = 16;
const ivBytes = 12;
const tagBytes = 16;
const headerBytes = saltBytes + ivBytes;

const form = document.querySelector("#download-form");
const platforms = document.querySelector("#platforms");
const code = document.querySelector("#download-code");
const reveal = document.querySelector("#reveal-code");
const unlock = document.querySelector("#unlock-button");
const progressRow = document.querySelector("#download-progress");
const progress = document.querySelector("#progress");
const status = document.querySelector("#download-status");
const result = document.querySelector("#download-result");
const save = document.querySelector("#save-file");
const hash = document.querySelector("#download-hash");
const subtle = globalThis.crypto?.subtle;
const updates = typeof updateAccess !== "undefined" && subtle ? updateAccess : null;
const firstAccess = document.querySelector("#first-access");
const savedAccess = document.querySelector("#saved-access");
const previous = document.querySelector("#previous-release");
const pickFile = document.querySelector("#pick-release");
const releaseFile = document.querySelector("#release-file");
const rememberChoice = document.querySelector("#remember-choice");
const remember = document.querySelector("#remember-access");
const updateButton = document.querySelector("#update-button");
const forget = document.querySelector("#forget-access");
let accessVersion = 0;
const transfer = document.querySelector("#transfer-size");
const hint = document.querySelector("#platform-hint");
let objectUrl;
let pending;
// Keep at most one failed, encrypted transfer for a corrected code. The
// passphrase and the decrypted file are never part of this retry buffer.
let retryFile;
let expiry;
function forgetTransfer() {
  if (expiry !== undefined) clearTimeout(expiry);
  retryFile = expiry = undefined;
}
function selectedPlatform() {
  return form.querySelector('input[name="platform"]:checked');
}
function changePlatform() {
  clearResult();
  forgetTransfer();
  const artifact = artifacts[selectedPlatform().value];
  hint.textContent = artifact.hint;
  unlock.textContent = artifact.label + " 잠금 해제";
  if (!updates) return;
  code.value = "";
  setCodeVisible(false);
  const windows = selectedPlatform().value === "windows";
  previous.hidden = false;
  document.querySelector("#file-help").textContent = windows
    ? "설치 폴더의 rift-coach.exe 또는 이전 설치 파일을 선택하세요. 파일은 이 PC에서만 확인합니다."
    : "이전에 받은 Rift Coach Mac ZIP을 선택하세요. 파일은 이 Mac에서만 확인합니다.";
  releaseFile.accept = windows ? ".exe" : ".zip";
  pickFile.classList.toggle("primary", windows && validInstalled);
  document.querySelector("#code-pane").open = !(windows && validInstalled);
  updateButton.textContent = windows && installed === published && validInstalled
    ? "현재 버전 다시 받기" : "업데이트 받기";
  refreshAccess();
}

function showAccess(saved, canRemember) {
  savedAccess.hidden = !saved;
  firstAccess.hidden = saved;
  code.disabled = saved || !!pending;
  rememberChoice.hidden = !canRemember;
  if (saved) {
    code.value = "";
    setCodeVisible(false);
  }
}

async function refreshAccess() {
  const version = ++accessVersion;
  showAccess(false, false);
  try {
    const grant = await updates.read(selectedPlatform().value);
    if (accessVersion === version && !pending) showAccess(!!grant && !code.value, true);
  } catch {
    // Storage may be disabled. The code and previous-file paths still work.
  }
}

// Compare public build IDs only. A different hash does not imply chronological order.
const installed = new URLSearchParams(globalThis.location?.search).get("windows");
const published = document.querySelector("#windows-build")?.textContent?.trim();
const validInstalled = /^[a-f0-9]{10,40}$/.test(installed);
if (validInstalled && /^[a-f0-9]{10,40}$/.test(published)) {
  const notice = document.querySelector("#build-check");
  notice.textContent = installed === published
    ? "현재 Windows 배포판을 사용 중입니다. 다시 설치할 필요가 없습니다."
    : `설치된 빌드 ${installed} · 배포 빌드 ${published} — 버전이 다릅니다. 아래 Windows 설치 파일로 교체할 수 있습니다.`;
  notice.hidden = false;
}

// A link from the Windows updater takes priority over a Mac browser.
if (validInstalled) {
  form.querySelector('input[value="windows"]').checked = true;
} else if (/^Mac/.test(globalThis.navigator?.platform) && !(globalThis.navigator?.maxTouchPoints > 1)) {
  form.querySelector('input[value="mac"]').checked = true;
}
changePlatform();

reveal.addEventListener("click", () => setCodeVisible(code.type === "password"));
if (subtle) {
  unlock.disabled = false;
  form.addEventListener("submit", unlockFile);
  platforms.addEventListener("change", changePlatform);
  code.addEventListener("input", clearResult);
  if (updates) {
    pickFile.addEventListener("click", () => releaseFile.click());
    releaseFile.addEventListener("change", event => {
      const file = releaseFile.files?.[0];
      releaseFile.value = "";
      if (file) unlockFile(event, "file", file);
    });
    updateButton.addEventListener("click", event => unlockFile(event, "saved"));
    forget.addEventListener("click", async () => {
      if (pending || forget.disabled) return;
      ++accessVersion;
      clearResult();
      forget.disabled = updateButton.disabled = platforms.disabled = true;
      try {
        await updates.forget(selectedPlatform().value);
        showAccess(false, true);
        showStatus("이 브라우저에서 선택한 운영체제의 업데이트 키를 지웠습니다.");
        pickFile.focus();
      } catch {
        showStatus("키를 지울 수 없습니다. 브라우저 설정에서 이 사이트의 데이터를 지워 주세요.", true);
      } finally {
        forget.disabled = updateButton.disabled = platforms.disabled = false;
      }
    });
    addEventListener("pageshow", event => { if (event.persisted) refreshAccess(); });
  }
} else {
  showStatus("이 브라우저에서는 HTTPS 연결로 페이지를 열어야 잠금을 해제할 수 있습니다.", true);
}
addEventListener("pagehide", () => {
  ++accessVersion;
  pending?.abort();
  pending = undefined;
  forgetTransfer();
  clearResult();
  code.value = "";
  setCodeVisible(false);
  if (subtle) setBusy(false);
});

async function updateKey(mode, platform, expectedHash, file, signal) {
  if (mode === "file" && (!file.size || file.size > 128 * 1024 * 1024)) {
    throw new DownloadError("기존 Rift Coach 파일을 선택하세요. 최대 크기는 128MB입니다.");
  }
  try {
    const grant = mode === "file"
      ? await updates.fromFile(platform, file)
      : await updates.read(platform);
    if (signal.aborted) return null;
    const key = await updates.unlock(platform, expectedHash, grant, signal);
    if (key) return key;
  } catch {
    throw new DownloadError("업데이트를 확인할 수 없습니다. 새로고침 후 다시 시도하거나 코드를 사용하세요.");
  }
  throw new DownloadError(mode === "file"
    ? "이 파일로는 확인할 수 없습니다. 배포받은 원본 파일이나 코드를 사용하세요."
    : "이전 확인 정보가 만료되었습니다. 기존 파일이나 코드로 다시 확인하세요.");
}

async function unlockFile(event, mode = "code", file) {
  event.preventDefault();
  if (pending || unlock.disabled) return;
  ++accessVersion;
  clearResult();
  const normalizedCode = code.value.normalize("NFC").replace(/[\p{White_Space}\uFEFF]+/gu, "");
  if (mode === "code" && !normalizedCode) {
    showStatus("다운로드 코드를 입력하세요.", true, true);
    code.focus();
    return;
  }

  const selected = selectedPlatform();
  const artifact = artifacts[selected.value];
  const expectedHash = selected.dataset.sha256;
  const request = new AbortController();
  pending = request;
  const cached = retryFile?.artifact === artifact && retryFile.hash === expectedHash ? retryFile.bytes : null;
  forgetTransfer();
  setBusy(true);
  const persist = updates && mode !== "saved" && remember.checked && !rememberChoice.hidden;
  let fallback = mode === "saved";
  let encrypted;
  let retry = false;
  try {
    let update;
    if (mode !== "code") {
      showStatus("이 브라우저에서 업데이트 권한을 확인하는 중…");
      update = await updateKey(mode, selected.value, expectedHash, file, request.signal);
      if (request.signal.aborted) return;
      fallback = false;
    }
    if (!cached) showStatus(artifact.label + "을 받는 중…");
    encrypted = cached ?? await fetchFile(artifact.name, expectedHash, request.signal);
    if (request.signal.aborted) return;
    progress.removeAttribute("value");
    showStatus("파일 무결성을 확인하는 중…");
    const plaintext = await decrypt(encrypted, normalizedCode, update);
    if (request.signal.aborted) return;
    const bytes = new Uint8Array(plaintext);
    if (!artifact.magic.every((byte, index) => bytes[index] === byte)) {
      throw new DownloadError("예상한 형식과 파일이 다릅니다. 배포 파일을 확인한 뒤 다시 시도하세요.");
    }
    showStatus("파일 저장을 준비하는 중…");
    const digest = await subtle.digest("SHA-256", plaintext);
    if (request.signal.aborted) return;
    const hex = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    if (hex !== expectedHash) {
      throw new DownloadError("페이지와 파일의 버전이 다릅니다. 새로고침 후 다시 받아 주세요.");
    }
    const verified = new Blob([plaintext], { type: artifact.type });
    let storageFailed = false;
    if (persist) {
      try {
        const grant = await updates.fromFile(selected.value, verified);
        if (request.signal.aborted) return;
        await updates.remember(selected.value, grant, request.signal);
        if (request.signal.aborted) return;
        showAccess(true, true);
      } catch {
        storageFailed = true;
      }
    }
    if (request.signal.aborted) return;
    objectUrl = URL.createObjectURL(verified);
    save.href = objectUrl;
    save.download = artifact.name;
    save.textContent = artifact.label + " 저장";
    hash.textContent = hex;
    code.value = "";
    setCodeVisible(false);
    result.hidden = false;
    const message = mode === "code" ? "파일 확인 완료 · 아래 버튼으로 저장하세요."
      : "저장이 시작되지 않으면 아래 버튼을 누르세요.";
    showStatus(storageFailed ? message + " 이 브라우저에는 업데이트 키를 저장하지 못했습니다." : message);
    save.focus();
    if (mode !== "code") save.click();
  } catch (error) {
    if (request.signal.aborted) return;
    if (fallback) showAccess(false, true);
    if (fallback || mode === "file") document.querySelector("#code-pane").open = true;
    if (error instanceof CodeError && encrypted.byteLength <= 96 * 1024 * 1024) {
      retryFile = { artifact, hash: expectedHash, bytes: encrypted };
      expiry = setTimeout(forgetTransfer, 120000);
    }
    clearResult();
    showStatus(error instanceof DownloadError ? error.message : "파일을 처리할 수 없습니다. 연결 상태를 확인하고 다시 시도하세요.", true, error instanceof CodeError);
    retry = true;
  } finally {
    if (pending === request) {
      pending = undefined;
      setBusy(false);
      if (retry) (mode === "code" ? code : savedAccess.hidden ? pickFile : updateButton).focus();
    }
  }
}

class DownloadError extends Error {}
class CodeError extends DownloadError {}

async function fetchFile(name, hash, signal) {
  const response = await fetch(`downloads/${name}.enc?v=${hash}`, { cache: "no-store", redirect: "error", signal });
  if (!response.ok || response.headers.get("Content-Type")?.startsWith("text/html")) {
    throw new DownloadError("선택한 배포 파일을 받을 수 없습니다. 잠시 후 다시 시도하세요.");
  }
  const length = Number(response.headers.get("Content-Length"));
  if (!response.body || !Number.isSafeInteger(length) || length <= 0 || response.headers.has("Content-Encoding")) {
    return new Uint8Array(await response.arrayBuffer());
  }

  const bytes = new Uint8Array(length);
  let loaded = 0;
  progress.max = length;
  progress.value = 0;
  const reader = response.body.getReader();
  let lastPercent = -1;
  while (true) {
    const { done, value: chunk } = await reader.read();
    if (done) break;
    if (loaded + chunk.byteLength > length) throw new DownloadError("파일 크기가 맞지 않습니다. 다시 시도하세요.");
    bytes.set(chunk, loaded);
    loaded += chunk.byteLength;
    const percent = Math.floor(100 * loaded / length);
    if (percent !== lastPercent && !signal.aborted) {
      lastPercent = percent;
      progress.value = loaded;
      transfer.textContent = percent + "% · " + (loaded / 1e6).toFixed(1) + " / " + (length / 1e6).toFixed(1) + " MB";
    }
  }
  if (loaded !== length) throw new DownloadError("파일이 끝까지 전송되지 않았습니다. 다시 시도하세요.");
  return bytes;
}

async function decrypt(encrypted, passphrase, update) {
  if (encrypted.byteLength <= headerBytes + tagBytes) {
    throw new DownloadError("암호화 파일이 손상되었거나 비어 있습니다. 다시 시도하세요.");
  }

  const key = update ?? await codeKey(encrypted, passphrase);

  try {
    return await subtle.decrypt({
      name: "AES-GCM",
      iv: encrypted.subarray(saltBytes, headerBytes),
      tagLength: tagBytes * 8,
    }, key, encrypted.subarray(headerBytes));
  } catch {
    if (update) throw new DownloadError("업데이트 파일을 확인할 수 없습니다. 새로고침 후 다시 시도하세요.");
    throw new CodeError("코드를 확인하고 다시 시도하세요. 계속 실패하면 새로고침해 파일을 다시 받으세요.");
  }
}

async function codeKey(encrypted, passphrase) {
  const encodedCode = new TextEncoder().encode(passphrase);
  let material;
  try {
    material = await subtle.importKey("raw", encodedCode, "PBKDF2", false, ["deriveKey"]);
  } finally {
    encodedCode.fill(0);
  }
  return subtle.deriveKey({
    name: "PBKDF2",
    hash: "SHA-256",
    iterations: 600000,
    salt: encrypted.subarray(0, saltBytes),
  }, material, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
}

function setBusy(busy) {
  platforms.disabled = busy;
  code.disabled = busy || (!!updates && !savedAccess.hidden);
  forget.disabled = updateButton.disabled = pickFile.disabled = remember.disabled = busy;
  reveal.disabled = busy;
  unlock.disabled = busy;
  unlock.textContent = busy ? "처리 중…" : artifacts[selectedPlatform().value].label + " 잠금 해제";
  transfer.textContent = "";
  progressRow.hidden = !busy;
  progress.removeAttribute("value");
}

function setCodeVisible(visible) {
  code.type = visible ? "text" : "password";
  reveal.textContent = visible ? "숨기기" : "코드 표시";
  reveal.setAttribute("aria-pressed", String(visible));
}

function showStatus(message, error = false, invalidCode = false) {
  code.setAttribute("aria-invalid", String(invalidCode));
  status.textContent = message;
  status.toggleAttribute("data-error", error);
}

function clearResult() {
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl);
    objectUrl = undefined;
  }
  save.removeAttribute("href");
  save.removeAttribute("download");
  hash.textContent = "";
  result.hidden = true;
  showStatus("");
}
