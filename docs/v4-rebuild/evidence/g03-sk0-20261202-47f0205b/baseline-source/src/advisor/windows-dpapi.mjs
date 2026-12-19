import { spawn } from "node:child_process";

const MAX_PAYLOAD_BYTES = 256 * 1024;
const POWERSHELL_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "Add-Type -AssemblyName System.Security",
  "$request = [Console]::In.ReadToEnd() | ConvertFrom-Json",
  "$bytes = [Convert]::FromBase64String($request.data)",
  "if ($request.operation -eq 'protect') {",
  "  $result = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)",
  "} elseif ($request.operation -eq 'unprotect') {",
  "  $result = [System.Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)",
  "} else { throw 'Unsupported operation' }",
  "[Console]::Out.Write([Convert]::ToBase64String($result))"
].join(";");

function transform(operation, value) {
  if (process.platform !== "win32") throw new Error("ChatGPT 憑證保護目前只支援 Windows DPAPI。");
  const input = Buffer.isBuffer(value) ? value : Buffer.from(String(value), "utf8");
  if (input.length > MAX_PAYLOAD_BYTES) throw new Error("本機 ChatGPT 憑證超出大小限制。");

  return new Promise((resolve, reject) => {
    const child = spawn("powershell.exe", ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", POWERSHELL_SCRIPT], {
      windowsHide: true,
      stdio: ["pipe", "pipe", "ignore"]
    });
    const chunks = [];
    let total = 0;
    child.stdout.on("data", (chunk) => {
      total += chunk.length;
      if (total > MAX_PAYLOAD_BYTES * 2) {
        child.kill();
        reject(new Error("Windows DPAPI 回覆超出大小限制。"));
        return;
      }
      chunks.push(chunk);
    });
    child.once("error", () => reject(new Error("無法使用 Windows DPAPI 保護 ChatGPT 憑證。")));
    child.once("close", (code) => {
      if (code !== 0) {
        reject(new Error("Windows DPAPI 未能處理 ChatGPT 憑證。"));
        return;
      }
      const output = Buffer.concat(chunks).toString("ascii").trim();
      if (!/^[A-Za-z0-9+/]+={0,2}$/u.test(output)) {
        reject(new Error("Windows DPAPI 回覆格式不正確。"));
        return;
      }
      const decoded = Buffer.from(output, "base64");
      resolve(operation === "protect" ? decoded.toString("base64") : decoded.toString("utf8"));
    });
    child.stdin.end(JSON.stringify({ operation, data: input.toString("base64") }));
  });
}

export function protectForCurrentWindowsUser(value) {
  return transform("protect", value);
}

export function unprotectForCurrentWindowsUser(value) {
  return transform("unprotect", Buffer.from(String(value), "base64"));
}
