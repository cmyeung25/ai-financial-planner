import assert from "node:assert/strict";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { startPortlessE2EDemo } from "../test-support/portless-e2e.mjs";

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : "playwright");
const demo = await startPortlessE2EDemo({
  routeName:"northstar-v4-h02-questions", dataPrefix:"ns-h02-browser-",
  serverPath:path.resolve("src/server.mjs"),
  envOverrides:{
    NODE_ENV:"test", NORTHSTAR_TEST_ADVISOR_MODULE:path.resolve("test-support/h02-scripted-advisor.mjs"),
    NORTHSTAR_INTERACTIVE_QUESTIONS_V1:"1", NORTHSTAR_ADVISOR_PROVIDER:"synthetic-local-fixture",
    NORTHSTAR_EXECUTION_PLAN_V1:"1", NORTHSTAR_HARNESS_MINIMAL_CONTEXT:"1",
    NORTHSTAR_HARNESS_RELIABILITY_V1:"1", NORTHSTAR_COMPACT_ADVISOR:"1",
    NORTHSTAR_ADVISOR_ANSWER:"1", NORTHSTAR_EXPENSE_PURPOSE_SCOPE_V2:"1",
    NORTHSTAR_EXPLICIT_BUDGET_FORCE_MODE:"shadow", NORTHSTAR_G03_A1_REPLY_CONTRACT:"strict",
    NORTHSTAR_SKILL_HARNESS_V1:"0", NORTHSTAR_ADVISOR_CONTEXT_ACTIVATION_V1:"0"
  }
});
let browser;
try {
  browser=await chromium.launch({headless:true,args:["--no-proxy-server","--host-resolver-rules=MAP *.localhost 127.0.0.1"]});
  const page=await browser.newPage({viewport:{width:375,height:760}});
  page.setDefaultTimeout(25000);
  page.setDefaultNavigationTimeout(45000);
  const errors=[];
  page.on("pageerror", error=>errors.push(error.message));
  const form=page.locator(".ns-interview").first();
  const rows=form.locator("fieldset");
  async function send(label) {
    const response=page.waitForResponse(r=>r.url().endsWith("/api/questions/respond"));
    await form.getByRole("button",{name:label}).click();
    const res=await response;
    const result=await res.json();
    assert.equal(res.status(),200,result.message);
    await page.locator("#intent-input:enabled").waitFor();
    return result;
  }
  await page.goto(demo.baseUrl,{waitUntil:"domcontentloaded"});
  await page.locator("#intent-input").fill("想先整理家庭財務");
  await page.locator("#composer button[type=submit]:enabled").click();
  await rows.first().waitFor();
  assert.doesNotMatch(await page.locator(".assistant-message").last().innerText(),/未能保存|平台財務狀態|Store／/);
  assert.equal(await rows.count(),3);
  assert.ok(await form.evaluate(f=>f.scrollWidth<=f.clientWidth+1 && f.getBoundingClientRect().right<=innerWidth));
  const choice=form.getByLabel("住屋或按揭",{exact:true});
  await choice.focus();
  await page.keyboard.press("Space");
  assert.ok(await choice.isChecked());
  await form.getByLabel("退休規劃",{exact:true}).check();
  const first=await send("送出回答");
  assert.equal(first.session.status,"partial");
  assert.match(first.userText,/住屋.*退休/);
  await page.getByText("你目前可動用嘅現金大約有幾多？",{exact:true}).waitFor();
  await page.reload();
  await rows.first().waitFor();
  assert.equal(await rows.count(),2);
  await rows.first().getByRole("textbox").fill("港元");
  // Commit in the server, then drop the HTTP reply before the UI starts the run.
  const dropped=Promise.withResolvers();
  await page.route("**/api/questions/respond",async route=>{
    try {
      const res=await route.fetch();
      const body=await res.json();
      await route.abort();
      dropped.resolve(body);
    } catch { dropped.reject(new Error("Could not inject dropped response")); }
  },{times:1});
  await form.getByRole("button",{name:"送出回答"}).click();
  const second=await dropped.promise;
  assert.equal(second.session.status,"partial");
  assert.notEqual(first.turnId,second.turnId);
  await page.reload();
  await rows.first().waitFor();
  assert.equal(await rows.count(),1);
  await page.getByRole("button",{name:"繼續處理上次回答"}).click();
  await page.getByText("呢筆收入係按咩期間計？",{exact:true}).waitFor();
  await page.locator("#intent-input:enabled").waitFor();
  await page.reload();
  await rows.first().waitFor();
  assert.equal(await page.getByRole("button",{name:"繼續處理上次回答"}).count(),0);
  assert.equal(await page.locator(".user-message").filter({hasText:"港元"}).count(),1);
  assert.equal((await send("取消提問")).session.status,"cancelled");
  await page.reload();
  await form.getByText("已取消提問").waitFor();
  assert.equal(await rows.count(),0);
  assert.deepEqual(errors,[]);
  console.log("PASS: scripted Runtime, narrow viewport, keyboard, multiple choice, partial, typed answer, lost-response recovery, reload, cancel",demo.baseUrl);
} finally {
  try { await browser?.close(); } finally { await demo.cleanup(); }
}
