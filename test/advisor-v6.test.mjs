import test from "node:test";
import assert from "node:assert/strict";
import {advisorV6Mode,v6Answer} from "../src/platform/advisor-v6.mjs";
test("V6 free limited to isolated mode",()=>{
 const e={NORTHSTAR_ADVISOR_AUTONOMY_V5:"1",NORTHSTAR_EXECUTION_PLAN_V1:"1",NORTHSTAR_ADVISOR_AUTONOMY_V6:"free"};
 assert.equal(advisorV6Mode(e),"off");
 assert.equal(advisorV6Mode({...e,NODE_ENV:"test",NORTHSTAR_TEST_QWEN4_OPT_IN:"1",NORTHSTAR_ADVISOR_PROVIDER:"local-openai-compatible",PORT:"4298",HOST:"127.0.0.1"}),"free");
});
test("V6 intact paragraphs, no sentence surgery",()=>{
 const reply="開支有邊啲可以調整？\n淡季通常幾耐？";
 assert.equal(v6Answer({reply},"guarded").analysis,reply);
 for(const x of ["已保存。","收入 456。","每月支出乘以年數。","已登記。","有三萬元。"])
 assert.equal(v6Answer({reply:x+reply},"guarded").analysis,"");
});
import {packAdvisorNarrative} from "../src/platform/advisor-v6.mjs";
test("V6 owns multiline serialization and ignores reasoning tags",()=>{
  const reply='如果收入有變，可以點安排？\n\n你覺得"必要"係指邊類開支？';
  assert.deepEqual(JSON.parse(packAdvisorNarrative(reply)),{reply});
  for(const x of ["SKIP","<think>private</think>","{}"])assert.equal(JSON.parse(packAdvisorNarrative(x)).reply,"");
});
