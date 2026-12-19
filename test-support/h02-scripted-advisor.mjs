// Isolated browser fixture only. No network or provider requests.
export function createScriptedAdvisorModel() {
  let turn = 0;
  return {providerMode:"synthetic-scripted-test",async complete({phase,tools}) {
    if (phase !== "execution_plan" || !tools.some(t=>t.function.name==="advisor_ask_user")) {
      throw new Error("Missing interactive execution plan");
    }
    const args = [
      {topics:["goal","currency","income"],reason:"start"},
      {topics:["cash"],reason:"cash"},
      {topics:["incomePeriod"],reason:"income"}
    ][turn++];
    if (!args) throw new Error("Unexpected additional model call");
    return {type:"tool_call",name:"advisor_ask_user",arguments:args};
  }};
}
