import test from "node:test";
import assert from "node:assert/strict";
import { advisorDisclosure } from "../public/advisor-disclosure.mjs";

test("advisor privacy disclosure distinguishes offline, loopback, and ChatGPT plan data flows", () => {
  const synthetic = advisorDisclosure("synthetic-local-fixture");
  assert.equal(synthetic.label, "離線示範助手");
  assert.match(synthetic.privacyText, /沒有連接 AI 模型/u);
  assert.match(synthetic.privacyText, /留在這部電腦/u);
  assert.match(synthetic.composerText, /沒有連接 AI 模型/u);

  const local = advisorDisclosure("local-openai-compatible");
  assert.equal(local.label, "這部電腦上的 AI 助手");
  assert.match(local.privacyText, /這部電腦上的 AI/u);
  assert.match(local.privacyText, /目前這段對話的近期內容/u);
  assert.match(local.privacyText, /不會送到網上其他地方/u);
  assert.match(local.privacyText, /隨時取消/u);
  assert.match(local.privacyText, /清除本工作階段供模型使用的對話脈絡/u);
  assert.match(local.composerText, /目前這段對話的近期內容/u);
  assert.match(local.composerText, /不會送到網上其他地方/u);
  assert.match(local.composerText, /只有你同意後/u);

  const chatgpt = advisorDisclosure("chatgpt-plan");
  assert.equal(chatgpt.label, "ChatGPT 助手");
  assert.match(chatgpt.privacyText, /對話傳到 OpenAI/u);
  assert.match(chatgpt.privacyText, /財務資料都會留在這部電腦/u);
  assert.match(chatgpt.privacyText, /撤回同意時會清除/u);
  assert.match(chatgpt.composerText, /設定開啟時/u);
  assert.match(chatgpt.composerText, /留在這部電腦/u);
});
