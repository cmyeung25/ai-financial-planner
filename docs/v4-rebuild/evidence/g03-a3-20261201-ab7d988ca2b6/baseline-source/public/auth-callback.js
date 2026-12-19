import { CHATGPT_AUTH_FAILURES } from "./chatgpt-auth-errors.mjs";

const status = new URLSearchParams(window.location.search).get("status");
const connected = status === "connected";
const reason = new URLSearchParams(window.location.search).get("reason");
const failure = CHATGPT_AUTH_FAILURES[reason] ?? CHATGPT_AUTH_FAILURES.unknown;
document.querySelector("#auth-callback-title").textContent = connected ? "ChatGPT 已連接" : "未能連接 ChatGPT";
document.querySelector("#auth-callback-copy").textContent = connected
  ? "請返回 North Star，選擇是否讓 ChatGPT 幫你整理對話。"
  : failure.detail;
if (!connected && reason === "unknown") {
  document.querySelector("#auth-callback-title").textContent = failure.title;
}
