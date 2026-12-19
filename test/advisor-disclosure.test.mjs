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
  const chatgpt = advisorDisclosure("chatgpt-plan");
  assert.match(chatgpt.privacyText, /OpenAI/);
  assert.match(chatgpt.privacyText, /ChatGPT 額度/);
  for (const disclosure of [local,chatgpt]) {
    assert.equal(disclosure.composerText, "AI 可能會出錯，請核對重要資料。");
    assert.doesNotMatch(JSON.stringify(disclosure), /同意|設定開啟|勾選/);
  }
});
