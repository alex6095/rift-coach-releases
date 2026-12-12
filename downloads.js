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
}

// Compare public build IDs only. A different hash does not imply chronological order.
const installed = new URLSearchParams(globalThis.location?.search).get("windows");
const published = document.querySelector("#windows-build")?.textContent?.trim();
if (/^[a-f0-9]{10,40}$/.test(installed) && /^[a-f0-9]{10,40}$/.test(published)) {
  const notice = document.querySelector("#build-check");
  notice.textContent = installed === published
    ? "현재 Windows 배포판을 사용 중입니다. 다시 설치할 필요가 없습니다."
    : `설치된 빌드 ${installed} · 배포 빌드 ${published} — 버전이 다릅니다. 아래 Windows 설치 파일로 교체할 수 있습니다.`;
  notice.hidden = false;
}

// A link from the Windows updater takes priority over a Mac browser.
if (/^[a-f0-9]{10,40}$/.test(installed)) {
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
} else {
  showStatus("이 브라우저에서는 HTTPS 연결로 페이지를 열어야 잠금을 해제할 수 있습니다.", true);
}
addEventListener("pagehide", () => {
  pending?.abort();
  pending = undefined;
  forgetTransfer();
  clearResult();
  code.value = "";
  setCodeVisible(false);
  if (subtle) setBusy(false);
});

async function unlockFile(event) {
  event.preventDefault();
  if (unlock.disabled) return;
  clearResult();
  const normalizedCode = code.value.normalize("NFC").replace(/[\p{White_Space}\uFEFF]+/gu, "");
  if (!normalizedCode) {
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
  if (!cached) showStatus(artifact.label + "을 받는 중…");
  let encrypted;
  let retry = false;
  try {
    encrypted = cached ?? await fetchFile(artifact.name, expectedHash, request.signal);
    if (request.signal.aborted) return;
    progress.removeAttribute("value");
    showStatus("다운로드 코드와 파일 무결성을 확인하는 중…");
    const plaintext = await decrypt(encrypted, normalizedCode);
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
    objectUrl = URL.createObjectURL(new Blob([plaintext], { type: artifact.type }));
    save.href = objectUrl;
    save.download = artifact.name;
    save.textContent = artifact.label + " 저장";
    hash.textContent = hex;
    code.value = "";
    setCodeVisible(false);
    result.hidden = false;
    showStatus("파일 확인 완료 · 아래 버튼으로 저장하세요.");
    save.focus();
  } catch (error) {
    if (request.signal.aborted) return;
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
      if (retry) code.focus();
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

async function decrypt(encrypted, passphrase) {
  if (encrypted.byteLength <= headerBytes + tagBytes) {
    throw new DownloadError("암호화 파일이 손상되었거나 비어 있습니다. 다시 시도하세요.");
  }

  const encodedCode = new TextEncoder().encode(passphrase);
  let material;
  try {
    material = await subtle.importKey("raw", encodedCode, "PBKDF2", false, ["deriveKey"]);
  } finally {
    encodedCode.fill(0);
  }
  const key = await subtle.deriveKey({
    name: "PBKDF2",
    hash: "SHA-256",
    iterations: 600000,
    salt: encrypted.subarray(0, saltBytes),
  }, material, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);

  try {
    return await subtle.decrypt({
      name: "AES-GCM",
      iv: encrypted.subarray(saltBytes, headerBytes),
      tagLength: tagBytes * 8,
    }, key, encrypted.subarray(headerBytes));
  } catch {
    throw new CodeError("코드를 확인하고 다시 시도하세요. 계속 실패하면 새로고침해 파일을 다시 받으세요.");
  }
}

function setBusy(busy) {
  platforms.disabled = busy;
  code.disabled = busy;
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
