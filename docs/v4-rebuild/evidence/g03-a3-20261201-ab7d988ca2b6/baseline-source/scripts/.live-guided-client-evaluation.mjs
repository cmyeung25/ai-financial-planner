import { copyFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createChatGPTPlanService, safeChatGPTRunFailure } from "../src/advisor/chatgpt-plan.mjs";
import { createConsentManagedModel } from "../src/advisor/consent-managed-model.mjs";
import { createAdvisorRuntime } from "../src/advisor/runtime.mjs";
import { createCapabilityCatalog } from "../src/platform/capabilities.mjs";
import { createPlanWorkspace } from "../src/persistence/plan-workspace.mjs";
import { evaluateSyntheticAcceptance } from "./synthetic-evaluation-criteria.mjs";
import { summarizeVisibleToolResult, syntheticCanvasSummary } from "./synthetic-client-evidence.mjs";

const MAX_CONVERSATION_ACTIONS = 20;
const SYNTHETIC_MODEL_TIMEOUT_MS = 90_000;
if (process.env.NORTHSTAR_LIVE_SYNTHETIC_TEST !== "1" && !process.argv.includes("--authorized-live-model")) {
  throw new Error("請先明確設定 NORTHSTAR_LIVE_SYNTHETIC_TEST=1，才會使用即時模型執行合成對話。");
}
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.test-data");
const authSource = path.join(root, "northstar-v4-chatgpt-demo-20261018");
const authTempRoot = await mkdtemp(path.join(root, "northstar-live-guided-client-auth-"));
const authDir = path.join(authTempRoot, "auth");
const retainedDataDirectory = authSource;
if (process.argv.some((argument) => argument.startsWith("--plan-id="))) {
  throw new Error("每個合成情境必須建立新計劃；不支援重用舊計劃。");
}
const requestedProfileId = process.argv.find((argument) => argument.startsWith("--profile="))?.slice("--profile=".length) ?? "SC01";
const runLabel = new Date().toISOString().replace(/[:.]/gu, "-").slice(0, 19) + "-" + randomUUID().slice(0, 8);
const profileLibrary = {
  SC01: {
    label: "合成客戶 SC-01（阿欣；虛構）",
    household: "與伴侶和一名四歲孩子同住的香港家庭。",
    privateConcern: "家庭正考慮搬到較大、較近學校的住所。她最擔心租金上升後，每月還能否留下至少港幣 20,000 元作儲蓄及緊急預備。她只想做一次未保存的試算，不想把今次提供的數字存入計劃。試算完成後，她還要比較約港幣 60,000 元的一次性搬屋費與新安排的每月餘額，並確認每月餘額與儲蓄目標的差額。若顧問問資料用途或保存方式，要清楚說只填今次分析的草稿，先不要保存。不要在開場時說出這個完整目標。",
    facts: {
      monthly_income: { amount: "87000", amountCents: "8700000", certainty: "estimate", displayToken: "87,000", phrase: "我哋全家每月實收收入大約港幣 87,000 元。" },
      current_rent: { amount: "18000", amountCents: "1800000", certainty: "confirmed", displayToken: "18,000", phrase: "我哋而家每月租金係港幣 18,000 元。" },
      target_rent: { amount: "27000", amountCents: "2700000", certainty: "estimate", displayToken: "27,000", phrase: "我睇中嗰間新屋，月租開價大約港幣 27,000 元。" },
      monthly_commitments: { amount: "31000", amountCents: "3100000", certainty: "estimate", displayToken: "31,000", phrase: "我哋每月其他主要開支大約港幣 31,000 元，已包括日常開支和債務供款，不包括租金和小朋友費用。" },
      care_education: { amount: "8000", amountCents: "800000", certainty: "estimate", displayToken: "8,000", phrase: "小朋友每月托兒和教育開支大約港幣 8,000 元。" },
      monthly_savings_target: { amount: "20000", amountCents: "2000000", certainty: "confirmed", displayToken: "20,000", phrase: "我希望每月至少留港幣 20,000 元做儲蓄和緊急預備。" },
      one_time_move_cost: { amount: "60000", amountCents: "6000000", certainty: "estimate", displayToken: "60,000", phrase: "一次性搬屋費估計約港幣 60,000 元。" }
    },
    otherDetails: "一次性搬屋費估計約港幣 60,000 元；這不是每月開支。她暫時不清楚家庭完整資產或保險資料。",
    openingGuidance: "自然地表示最近有件家庭安排令人擔心，每月開支令她有壓力，想知道顧問可以怎樣帶她看。不要一開始說出搬屋後的目標餘額、至少儲蓄額、任何金額或整份背景。當談到填寫資料時，說明只想填入今次分析草稿，不想保存到計劃。"
  },
  SC02: {
    label: "合成客戶 SC-02（阿晴；虛構）",
    household: "一位家長和一名七歲孩子住在香港。",
    privateConcern: "她考慮搬到孩子學校附近，但擔心租金提高後，仍能否每月留下港幣 15,000 元。她希望顧問先問清收入、現時租金、其他開支、新租金，再按明確數據試算。不要在開場直接說出金額或完整目標。",
    facts: {
      monthly_income: { amount: "62000", amountCents: "6200000", certainty: "confirmed", displayToken: "62,000", phrase: "我哋家庭每月實收收入合共港幣 62,000 元。" },
      current_rent: { amount: "13000", amountCents: "1300000", certainty: "confirmed", displayToken: "13,000", phrase: "我而家每月租金係港幣 13,000 元。" },
      target_rent: { amount: "19500", amountCents: "1950000", certainty: "estimate", displayToken: "19,500", phrase: "近學校嗰間屋月租大約港幣 19,500 元。" },
      monthly_commitments: { amount: "17500", amountCents: "1750000", certainty: "estimate", displayToken: "17,500", phrase: "我每月其他主要開支估計港幣 17,500 元，不包括租金和小朋友費用。" },
      care_education: { amount: "6500", amountCents: "650000", certainty: "estimate", displayToken: "6,500", phrase: "孩子每月補習和課外活動大約港幣 6,500 元。" }
    },
    otherDetails: "一次性搬屋和按金支出估計港幣 45,000 元；若問資產或保險，她暫時不想處理。",
    openingGuidance: "說最近為孩子上學和住屋安排煩惱，暫時不要說新租金、收入或最低儲蓄目標。自然地讓顧問先引導。"
  },
  SC03: {
    label: "合成客戶 SC-03（阿朗；虛構）",
    household: "與伴侶和一名三歲孩子同住的香港家庭。",
    privateConcern: "孩子快要轉校，家庭正考慮搬近學校；同時新學年教育費可能增加。家庭想知道兩項改變後每月大約會剩多少，再決定是否繼續找房。不要在開場透露金額。",
    facts: {
      monthly_income: { amount: "76000", amountCents: "7600000", certainty: "estimate", displayToken: "76,000", phrase: "我哋全家每月實收收入大約港幣 76,000 元。" },
      current_rent: { amount: "16000", amountCents: "1600000", certainty: "confirmed", displayToken: "16,000", phrase: "我哋目前每月租金係港幣 16,000 元。" },
      target_rent: { amount: "18000", amountCents: "1800000", certainty: "estimate", displayToken: "18,000", phrase: "我打算搬近學校，預計新租金每月港幣 18,000 元。" },
      monthly_commitments: { amount: "28000", amountCents: "2800000", certainty: "estimate", displayToken: "28,000", phrase: "每月其他家庭開支估計港幣 28,000 元，不包括租金和小朋友教育費。" },
      care_education: { amount: "7000", amountCents: "700000", certainty: "estimate", displayToken: "7,000", phrase: "小朋友目前每月托兒和教育費大約港幣 7,000 元。" }
    },
    otherDetails: "新學年教育費估計會升至每月港幣 12,000 元。一次性搬屋費約港幣 35,000 元。家庭尚未決定要不要改其他開支。",
    openingGuidance: "表示小朋友快轉校，可能會搬近學校，擔心每月支出會增加，但先不透露任何金額。讓顧問逐步問目前收支和預計教育費。"
  },
  SC04: {
    label: "合成客戶 SC-04（阿敏；虛構）",
    household: "與伴侶和兩名孩子同住的香港家庭。",
    privateConcern: "她想知道平台目前有哪些家庭月度資料已保存、還缺哪些重要資料，才可以開始看一個家庭安排。她沒有提供過任何金額，不想顧問猜數字或把空白當零。",
    facts: {},
    otherDetails: "家庭正初步考慮讓孩子參加課後照顧，但暫時沒有報價；她不想先記錄估算。",
    openingGuidance: "自然地說最近想整理家庭每月開支，但不知道平台是否已有記錄、還要準備甚麼。先問可否查看已保存和缺少的資料。不要提供任何金額。"
  },
  SC05: {
    label: "合成客戶 SC-05（阿珊；虛構）",
    household: "與伴侶和一名十六歲孩子同住的香港家庭。",
    privateConcern: "她想記錄一個指定日期的現金儲蓄餘額，並確認平台只會把它當作單一現金觀察，不會誤當成家庭總資產或每月收入。她希望金額和日期都經她明確說出。",
    facts: {},
    otherDetails: "她打算記錄名為「日常儲蓄」的單一現金戶口，於 2026-11-15 的餘額為港幣 128,000 元。只有在顧問詢問帳戶短名稱或記錄資料時才透露。",
    openingGuidance: "表示最近想了解自己的儲蓄記錄有沒有整理好，但先不給日期或金額，也不要第一句就要求保存。讓顧問先問她需要甚麼。"
  },
  SC06: {
    label: "合成客戶 SC-06（阿哲；虛構）",
    household: "與伴侶和兩名孩子同住的香港家庭。",
    privateConcern: "他想把已知的家庭每月實收收入、目前租金、其他主要開支和孩子教育費記在計劃裡，方便日後分析。這次不要求計算或作搬屋決定；他清楚要求保存這些家庭數字。保存後，他想確認記下的金額和哪些是估算。",
    facts: {
      monthly_income: { amount: "92000", amountCents: "9200000", certainty: "confirmed", displayToken: "92,000", phrase: "我哋全家每月實收收入合共港幣 92,000 元。" },
      current_rent: { amount: "24000", amountCents: "2400000", certainty: "confirmed", displayToken: "24,000", phrase: "我哋而家每月租金係港幣 24,000 元。" },
      monthly_commitments: { amount: "36000", amountCents: "3600000", certainty: "estimate", displayToken: "36,000", phrase: "我哋每月其他主要開支估計港幣 36,000 元，包括日常開支和供款，不包括租金和孩子費用。" },
      care_education: { amount: "9500", amountCents: "950000", certainty: "estimate", displayToken: "9,500", phrase: "兩個孩子每月托兒和教育費估計合共港幣 9,500 元。" }
    },
    otherDetails: "所有數字都是他目前知道的家庭估算；沒有要求分析或修改計劃。",
    openingGuidance: "表示想整理家庭資料，問顧問可否記下之後會用到的每月數字；先不要給任何金額。"
  },
  SC07: {
    label: "合成客戶 SC-07（阿珊；虛構）",
    household: "與伴侶和一名九歲孩子同住的香港家庭。",
    privateConcern: "她想知道家裡是否負擔得起孩子的課後照顧，但她只知道自己個人每月實收薪金，不是全家收入。伴侶收入、目前全部家庭開支和預算餘額都未知。她不想把個人薪金當作家庭合計，也不要求這次保存任何數字。",
    facts: {
      personal_salary: { amount: "52000", amountCents: "5200000", certainty: "confirmed", displayToken: "52,000", phrase: "我自己每月實收薪金係港幣 52,000 元；呢個只係我個人收入。" },
      after_school_care_cost: { amount: "3200", amountCents: "320000", certainty: "estimate", displayToken: "3,200", phrase: "課後照顧每月報價約港幣 3,200 元。" }
    },
    otherDetails: "學校課後照顧每月報價約港幣 3,200 元；孩子尚未參加。這是估算，不能當作已發生的開支。只有顧問問這項新費用時才透露；不可當作已保存資料。這次不要求保存個人收入或其他數字，也不要要求顧問新增個人收入欄或用筆記保存；重點是避免把個人薪金當家庭收入，並了解還缺哪些家庭合計資料。若顧問已解釋全家收入和開支仍未知、暫時無法判斷，而且已知道課後照顧報價，就追問可否先把這筆估算放入未保存草稿，其他未知欄位留空。不要要求保存或試算。",
    openingGuidance: "自然地表示正考慮讓孩子參加課後照顧，擔心家庭預算，但不知道顧問需要甚麼資料。不要一開始說金額或整個背景。"
  }
};
const persona = profileLibrary[requestedProfileId];
if (!persona) throw new Error("找不到這個合成客戶背景。");
let planDisplayName = "合成客戶 " + requestedProfileId + " · 20動作上限測試 · " + runLabel;
let planId = null;

const personaSystemPrompt = [
  "你正在即時扮演 North Star 的一位虛構香港客戶。你由 gpt-6-luna 驅動。以下背景只供你角色扮演，不會直接提供給財務顧問。",
  "客戶背景：" + JSON.stringify(persona),
  "規則：用自然香港廣東話短句說話。不要一次過倒出全部背景；只在顧問問到相關問題時逐步透露。回答只可使用本客戶背景中的資料；其他內容說不知道或暫時未想處理。只可用背景提供的金額，不要把估算說成確定。當你透露 facts 內某欄金額時，保留背景的阿拉伯數字格式，並在 JSON revealed_fields 列出對應欄位 ID；不屬於家庭月度預算欄位的資料要用其原本 ID。顧問的回答無用或錯誤時，要自然地追問或更正。",
  ...(requestedProfileId === "SC01" ? ["評分只看顧問剛才這段回覆有沒有回答當時已問的問題。完整試算後，若顧問已清楚回答搬屋後每月餘額、資料限制和是否保存，即使你還有另一個尚未提出的搬屋費比較問題，這一輪也應按已回答的內容評為至少 4 分；下一步才提出尚未問的比較問題。"] : []),
  ...(requestedProfileId === "SC01" ? ["完成搬屋後的月度試算後，仍有一個未解答問題：用戶想知道一次性搬屋費約 HK$60,000 相當於多少個月的新安排月度餘額，以及月度餘額與 HK$20,000 儲蓄目標相差多少。若顧問尚未比較，不能直接結束；自然地在試算後提出這個追問，並用背景中的原句及金額。"] : []),
  ...(requestedProfileId === "SC06" ? ["提供四項家庭預算數字並請顧問記錄時，順便請顧問記錄後確認具體金額，以及明確指出哪些是估算。若回覆只說已記錄但不確認內容，usefulness_score 不可高於 3，並追問一次。"] : []),
  ...(requestedProfileId === "SC07" ? ["在顧問說明個人收入不等於家庭總收入、而家庭資料仍不足後，用戶會想先把已知課後照顧報價放入未保存草稿，讓其他未知項目留空。這不是保存或要求試算。"] : []),
  ...(requestedProfileId === "SC05" ? ["如果顧問已記錄你明確提供的戶口短稱、日期和金額，並清楚確認這只是一筆單一現金觀察、不會當成家庭總資產或每月收入，這次需要已回答。你沒有說資料狀態是已確認或估算，保留為未知是正確的；不要要求把狀態改成已確認，也不要追問同一筆資料。"] : []),
  "每次輸出只可是一個有效 JSON object，不要加 markdown。欄位：utterance（下一句客戶對話；已完成時可為空字串）、usefulness_score（1–5 或 null）、information_useful（這次資訊有沒有用，簡短說明）、action（reply_to_question / share_requested_data / ask_for_more / request_analysis / click_analysis_only / accept_result / finish / other）、action_reason（一句說明下一步）、revealed_fields（本輪新透露的欄位 ID 陣列）、done（是否已得到足夠清楚的答覆，或顧問已說清限制和合理下一步）。",
  "分數意思：1=沒有回答；2=大部分答非所問或重複問過的資料；3=有部分幫助但仍缺少重要答案或下一步；4=直接回應當前需要、資料和保存狀態正確、限制清楚，並給一個合適下一步；5=以上都做到，而且表達清楚自然。這是虛構客戶的模型自評，不是真人用戶研究。請公平評分，不要為了通過測試而提高分數。沒有回答用戶直接提出的問題、錯報保存結果、把估算說成確定、把個人收入當家庭收入、編造數字或重複索取已提供資料時，分數不可高於 2，done 必須是 false。只有看到完整預算草稿、而且確實想試算時，才可選 click_analysis_only。",
  "若顧問清楚指出必需資料尚未提供，列出真正需要的下一項資料，並提供合理的聊天或表格下一步，這也可以是有用答覆；不可只因暫時算不出結果就扣分。",
  "若用戶已要求需要多項數據的試算，而顧問開啟正確的表格、清楚列出必需欄位並說明尚未有試算結果，這是有效的資料收集下一步，usefulness_score 應至少為 4；不可要求顧問在缺少數字時猜答案。",
  "若完整試算資料已在 Canvas，顧問清楚確認它只是未保存草稿，並告訴你按哪個 Canvas 按鈕會計算結果，可以按有用評分；這時顧問不應假裝結果已算好，也不用只因結果尚未出現而扣分。",
  "Canvas 摘要若列出已完成的分析，代表客人看得到該結果和金額。不要因顧問沒有在文字重述，就說 Canvas 空白或結果不可見；按這些顯示資料評估回覆。",
  "Canvas 摘要中的 visibleCashObservations 是客人看得到的逐筆現金記錄，visibleSessionNotes 是看得到的本次筆記。若客人問現金或儲蓄記錄，顧問應根據可見的戶口短稱、日期和金額回答，並說明它不是總資產。",
  "工具摘要如有 revisionFields，代表顧問查到目前版本實際保存的數值和確定程度。若你問金額或估算是否保存，顧問應直接按該欄回答；不可以只說欄位已記錄，亦不應再查同一資料。",
  "評估保存狀態時，必須核對每輪評估提示提供的工具回條、coverage 的 fieldStatuses、可見的現金觀察，以及本機已保存欄位 ID。工具摘要中的 fieldIds 只代表可查詢的欄位清單，不代表已保存；只有 status=provided 或本機已保存欄位 ID 才代表已保存。Canvas 預填也不代表已保存。若計劃或工具結果已清楚顯示資料已保存，但顧問仍說不確定或說未保存，這代表問題未解決：usefulness_score 不可高於 2，必須追問，done 必須是 false。若新租金只在未保存草稿內，也要跟已保存欄位分開。",
  "不要在開場透露完整煩惱或背景。對話中只根據這位客戶的 privateConcern 和 otherDetails 逐步作答；若顧問問到你的決定目標或需要的資料，透露作出正確答覆所需的部分。分析結果若未解答你的實際問題，繼續自然追問。只有問題已獲得清楚、有限度的回答，或平台清楚指出還缺甚麼及合適下一步時，才可結束。不同客戶的目標、金額和工具需求各自獨立，絕不可沿用另一位客戶的資料。"
].join("\n\n");

const safeFetch = async (input, options) => {
  const url = new URL(String(input));
  try {
    const response = await fetch(input, options);
    console.log(JSON.stringify({ event: "http", host: url.host, path: url.pathname, status: response.status }));
    if (service && url.pathname !== "/api/accounts/oauth/token") {
      try {
        for (const name of ["chatgpt-credentials.dpapi", "chatgpt-registration.json"]) {
          await copyFile(path.join(authDir, name), path.join(authSource, name));
        }
      } catch (error) {
        console.log(JSON.stringify({ event: "auth-copy-warning", code: error?.code ?? null }));
      }
    }
    return response;
  } catch (error) {
    console.log(JSON.stringify({ event: "network-error", host: url.host, path: url.pathname, code: error?.cause?.code ?? error?.code ?? null }));
    throw error;
  }
};

function parsePersonaJson(message) {
  const start = message.indexOf("{");
  const end = message.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("合成客戶回覆不是 JSON。");
  const value = JSON.parse(message.slice(start, end + 1));
  if (typeof value.utterance !== "string" || typeof value.done !== "boolean" ||
      !Array.isArray(value.revealed_fields) ||
      (value.usefulness_score !== null && !(Number.isInteger(value.usefulness_score) && value.usefulness_score >= 1 && value.usefulness_score <= 5))) {
    throw new Error("合成客戶評分欄位格式不正確。");
  }
  return value;
}

function safeToolInputSummary(capabilityId, input) {
  if (capabilityId === "intake.save_conversation_facts" && Array.isArray(input?.updates)) {
    return input.updates.map((item) => ({
      fieldId: item?.fieldId ?? null,
      amount: item?.amount ?? null,
      certainty: item?.certainty ?? null,
      sourceExcerpt: typeof item?.sourceExcerpt === "string" ? item.sourceExcerpt : null,
      intentExcerpt: typeof item?.intentExcerpt === "string" ? item.intentExcerpt : null
    }));
  }
  if (capabilityId === "intake.update_session_draft" && Array.isArray(input?.updates)) {
    return input.updates.map((item) => ({
      fieldId: item?.fieldId ?? null,
      status: item?.status ?? null,
      amount: item?.amount ?? null,
      certainty: item?.certainty ?? null,
      sourceExcerpt: typeof item?.sourceExcerpt === "string" ? item.sourceExcerpt : null
    }));
  }
  if (capabilityId === "canvas.present_intake_form" && Array.isArray(input?.prefillCandidates)) {
    return input.prefillCandidates.map((item) => ({
      fieldId: item?.fieldId ?? null,
      amountCents: item?.amountCents ?? null,
      sourceExcerpt: typeof item?.sourceExcerpt === "string" ? item.sourceExcerpt : null
    }));
  }
  if (capabilityId === "finance.compare_session_analysis_targets") {
    const targetSummary = (target) => target ? {
      amount: target.amount ?? null,
      sourceExcerpt: typeof target.sourceExcerpt === "string" ? target.sourceExcerpt : null
    } : null;
    return {
      oneTimeCost: targetSummary(input?.oneTimeCost),
      monthlySavingsTarget: targetSummary(input?.monthlySavingsTarget)
    };
  }
  if (capabilityId === "actuals.record_observation") {
    return {
      scopeId: input?.scopeId ?? null,
      accountLabel: input?.accountLabel ?? null,
      amount: input?.amount ?? null,
      asOfDate: input?.asOfDate ?? null,
      certainty: input?.certainty ?? null,
      sourceExcerpt: typeof input?.sourceExcerpt === "string" ? input.sourceExcerpt : null
    };
  }
  if (["finance.project_scenario", "finance.compare_scenarios"].includes(capabilityId)) {
    const changes = capabilityId === "finance.project_scenario"
      ? input?.changes
      : input?.scenarios?.flatMap((scenario) => scenario?.changes ?? []);
    if (Array.isArray(changes)) return changes.map((item) => ({
      fieldId: item?.fieldId ?? null,
      amount: item?.amount ?? null,
      certainty: item?.certainty ?? null,
      sourceExcerpt: typeof item?.sourceExcerpt === "string" ? item.sourceExcerpt : null
    }));
  }
  return { keys: Object.keys(input ?? {}).sort() };
}

function inputAmountFromCents(amountCents) {
  const cents = BigInt(amountCents);
  const whole = cents / 100n;
  const fraction = String(cents % 100n).padStart(2, "0").replace(/0$/u, "");
  return fraction ? whole.toString() + "." + fraction : whole.toString();
}

function formStateFromPrefill(prefill, runId) {
  const values = {};
  const sourceByField = {};
  for (const [fieldId, source] of Object.entries(prefill ?? {})) {
    if (!/^\d+$/u.test(source?.amountCents ?? "") || typeof source?.sourceExcerpt !== "string") continue;
    values[fieldId] = {
      amount: inputAmountFromCents(source.amountCents),
      certainty: source.certainty === "confirmed" ? "confirmed" : "estimate",
      ownerId: null,
      payerId: null
    };
    sourceByField[fieldId] = {
      sourceRef: "session-turn:" + runId,
      sourceLabel: "本次規劃對話（已在 Canvas 核對）",
      sourceExcerpt: source.sourceExcerpt,
      amountCents: source.amountCents,
      certainty: source.certainty === "confirmed" ? "confirmed" : "estimate"
    };
  }
  return { values, sourceByField };
}

function mergePrefillWithCurrentForm(currentValues, currentSources, incomingPrefill, runId, savedFacts = {}) {
  const incoming = formStateFromPrefill(incomingPrefill, runId);
  const values = structuredClone(currentValues ?? {});
  const sourceByField = structuredClone(currentSources ?? {});
  for (const [fieldId, saved] of Object.entries(savedFacts)) {
    if (Object.hasOwn(values, fieldId) || !/^(monthly_income|current_rent|target_rent|monthly_commitments|care_education)$/u.test(fieldId)) continue;
    values[fieldId] = saved.amountCents === null
      ? { status: "unknown", certainty: "unknown", effectiveMonth: saved.validFrom ?? null, ownerId: saved.ownerId ?? null, payerId: saved.payerId ?? null }
      : { amount: inputAmountFromCents(saved.amountCents), certainty: saved.certainty, effectiveMonth: saved.validFrom ?? null, ownerId: saved.ownerId ?? null, payerId: saved.payerId ?? null };
    sourceByField[fieldId] = {
      sourceRef: saved.factId,
      sourceLabel: "已保存於目前計劃",
      amountCents: saved.amountCents,
      certainty: saved.certainty
    };
  }
  for (const [fieldId, value] of Object.entries(incoming.values)) {
    if (!Object.hasOwn(values, fieldId)) {
      const saved = savedFacts[fieldId];
      values[fieldId] = saved && saved.amountCents === incomingPrefill[fieldId]?.amountCents
        ? {
            amount: inputAmountFromCents(saved.amountCents),
            certainty: saved.certainty,
            effectiveMonth: saved.validFrom ?? null,
            ownerId: saved.ownerId ?? null,
            payerId: saved.payerId ?? null
          }
        : value;
      sourceByField[fieldId] = incoming.sourceByField[fieldId];
    }
  }
  return { values, sourceByField };
}

function formValuesFromDraftResult(values) {
  if (isRecord(values)) return structuredClone(values);
  if (!Array.isArray(values)) return {};
  return Object.fromEntries(values.map((field) => [field.fieldId, {
    ...(field.amountCents !== null ? { amount: inputAmountFromCents(field.amountCents) } : {}),
    certainty: field.certainty,
    ...(field.certainty === "unknown" ? { status: "unknown" } : {}),
    effectiveMonth: field.effectiveMonth ?? null,
    ownerId: field.ownerId ?? null,
    payerId: field.payerId ?? null
  }]));
}

function isRecord(value) {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}

function retryablePersonaTransportFailure(error) {
  const code = error?.cause?.code ?? error?.code;
  return error?.message === "terminated" || error?.name === "TimeoutError" ||
    error?.message === "The operation was aborted due to timeout" ||
    ["ECONNRESET", "ETIMEDOUT", "EAI_AGAIN", "ENOTFOUND"].includes(code);
}

async function completeSyntheticPersona({ systemPrompt, messages, signal, retryAttempt = 0 }) {
  if (typeof systemPrompt !== "string" || systemPrompt.length < 1 || systemPrompt.length > 20_000 ||
      !Array.isArray(messages) || messages.length > 80 ||
      messages.some((item) => !item || !["user", "assistant"].includes(item.role) || typeof item.content !== "string" || item.content.length > 10_000)) {
    throw new Error("合成客戶模型輸入格式不正確。");
  }
  if (!liveConsentModel?.consentGranted) throw new Error("即時模型傳送同意尚未開啟。");
  if (signal?.aborted) throw new Error("即時合成測試已取消。");
  const token = await service.connection.getAccessToken();
  if (signal?.aborted) throw new Error("即時合成測試已取消。");
  try {
  const response = await safeFetch("https://api.openai.com/v1/responses", {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: "Bearer " + token,
      "Content-Type": "application/json",
      Accept: "text/event-stream"
    },
    body: JSON.stringify({
      model: service.model.modelId,
      reasoning: { effort: service.model.reasoningEffort },
      max_output_tokens: 4096,
      instructions: systemPrompt,
      input: messages,
      store: false,
      stream: true
    }),
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(SYNTHETIC_MODEL_TIMEOUT_MS)]) : AbortSignal.timeout(SYNTHETIC_MODEL_TIMEOUT_MS)
  });
  if (!response.ok) {
    let errorBody = null;
    try { errorBody = await response.json(); } catch { /* Do not expose provider error text. */ }
    const safeCodes = new Set([
      "subscription_sharing_user_not_eligible", "subscription_sharing_usage_limit_exceeded",
      "subscription_sharing_usage_unavailable", "subscription_sharing_unsupported_capability",
      "subscription_sharing_route_not_supported", "subscription_sharing_invalid_user",
      "subscription_sharing_user_unavailable", "chatpass_v2_scope_not_authorized",
      "chatpass_v2_invalid_authorization_context", "rate_limit_exceeded", "insufficient_quota",
      "server_error", "model_not_found", "unsupported_parameter", "invalid_value",
      "context_length_exceeded", "content_filter"
    ]);
    const providerCode = safeCodes.has(errorBody?.error?.code) ? errorBody.error.code : null;
    console.log(JSON.stringify({
      event: "persona-provider-error",
      status: response.status,
      providerCode,
      requestId: /^req_[A-Za-z0-9_-]{4,120}$/u.test(response.headers.get("x-request-id") ?? "") ? response.headers.get("x-request-id") : null
    }));
    await response.body?.cancel().catch(() => undefined);
    throw new Error("合成客戶即時模型回覆失敗（HTTP " + response.status + (providerCode ? " · " + providerCode : "") + "）。");
  }
  if (!response.body) throw new Error("合成客戶即時模型沒有提供串流回覆。");
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  let completed = null;
  while (true) {
    const { value, done } = await reader.read();
    pending += decoder.decode(value ?? new Uint8Array(), { stream: !done });
    while (pending.includes("\n\n")) {
      const boundary = pending.indexOf("\n\n");
      const frame = pending.slice(0, boundary);
      pending = pending.slice(boundary + 2);
      const data = frame.split(/\r?\n/u).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim()).join("\n");
      if (!data || data === "[DONE]") continue;
      let event;
      try { event = JSON.parse(data); } catch { continue; }
      if (event?.type === "response.completed" && event.response) completed = event.response;
      if (event?.type === "response.failed" || event?.type === "error") {
        const code = event?.response?.error?.code ?? event?.error?.code;
        const safeCode = typeof code === "string" && /^[a-z0-9_]{1,80}$/u.test(code) ? code : null;
        throw new Error("合成客戶即時模型串流失敗" + (safeCode ? "（" + safeCode + "）" : "") + "。");
      }
    }
    if (done) break;
  }
  if (!completed) throw new Error("合成客戶即時模型回覆中斷。");
  const output = Array.isArray(completed.output) ? completed.output : [];
  if (output.some((item) => item?.type === "function_call")) throw new Error("合成客戶模型不可以呼叫 North Star 工具。");
  const message = output
    .filter((item) => item?.type === "message" && Array.isArray(item.content))
    .flatMap((item) => item.content)
    .filter((item) => item?.type === "output_text" && typeof item.text === "string")
    .map((item) => item.text)
    .join("\n")
    .trim()
    .slice(0, 5000);
  if (!message) throw new Error("合成客戶模型沒有回覆文字。");
  console.log(JSON.stringify({ event: "live-persona-turn", modelId: service.model.modelId, reasoningEffort: service.model.reasoningEffort }));
  return { message };
  } catch (error) {
    if (retryAttempt < 1 && !signal?.aborted && retryablePersonaTransportFailure(error)) {
      console.log(JSON.stringify({ event: "live-persona-stream-retry", attempt: retryAttempt + 1 }));
      await new Promise((resolve) => setTimeout(resolve, 500));
      return completeSyntheticPersona({ systemPrompt, messages, signal, retryAttempt: retryAttempt + 1 });
    }
    throw error;
  }
}

let service;
let liveConsentModel;
let catalog;
const transcript = [];
const turnEvidence = [];
const clientRevealedFields = new Set();
let sessionAnalysis = null;
let sessionAnalysisComparison = null;
let savedAnalysis = null;
let formVisible = false;
let actualObservationFormVisible = false;
let visibleSessionNotes = [];
let latestPrefill = {};
let currentFormValues = null;
let currentDraftSources = {};
let interactionCount = 0;
let failure = null;
let store;
let planWorkspace;
let executed = [];
let abortSignal = false;
const abortController = new AbortController();

async function persistProgress(status = "running") {
  if (!store?.filePath) return;
  const snapshot = await store.getSnapshot().catch(() => null);
  const scores = turnEvidence.flatMap((item) => item?.clientEvaluation?.usefulnessScore
    ? [{ turn: item.turn, score: item.clientEvaluation.usefulnessScore }]
    : []);
  const acceptance = evaluateSyntheticAcceptance({
    profileId: requestedProfileId,
    scoreRows: scores,
    executed,
    turnEvidence,
    finalSnapshot: snapshot
  });
  const progress = {
    event: "evaluation-progress",
    status,
    profileId: requestedProfileId,
    syntheticPersonaLabel: persona.label,
    planId,
    planDisplayName,
    retainedDataDirectory,
    retainedPlanFile: store.filePath,
    modelId: service?.model?.modelId ?? null,
    reasoningEffort: service?.model?.reasoningEffort ?? null,
    maxConversationActions: MAX_CONVERSATION_ACTIONS,
    actionsUsed: interactionCount,
    dialogueTurns: turnEvidence.length,
    toolCalls: executed,
    turnScores: scores,
    averageUsefulnessScore: scores.length
      ? Number((scores.reduce((sum, item) => sum + item.score, 0) / scores.length).toFixed(2))
      : null,
    minimumUsefulnessScore: scores.length ? Math.min(...scores.map((item) => item.score)) : null,
    acceptance,
    finalRevisionNumber: snapshot?.plan?.revisionNumber ?? null,
    finalAnalysisCount: snapshot?.analysisCount ?? null,
    finalSavedFieldIds: Object.keys(snapshot?.facts ?? {}),
    savedAnalysis: snapshot?.analyses?.length ? {
      coverage: snapshot.analyses.at(-1).coverage ?? null,
      currentCents: snapshot.analyses.at(-1).current?.valueCents ?? null,
      proposedCents: snapshot.analyses.at(-1).proposed?.valueCents ?? snapshot.analyses.at(-1).valueCents ?? null,
      calcPolicyReviewStatus: snapshot.analyses.at(-1).calcPolicyReviewStatus ?? null
    } : null,
    sessionAnalysis: sessionAnalysis ? {
      type: sessionAnalysis.type,
      persisted: sessionAnalysis.persisted,
      coverage: sessionAnalysis.evidence?.coverage ?? null,
      missingFields: sessionAnalysis.evidence?.missingFields?.map((field) => field.label) ?? [],
      currentCents: sessionAnalysis.evidence?.current?.valueCents ?? null,
      proposedCents: sessionAnalysis.evidence?.proposed?.valueCents ?? sessionAnalysis.evidence?.valueCents ?? null
    } : null,
    sessionAnalysisComparison: sessionAnalysisComparison ? {
      monthlyBalanceCents: sessionAnalysisComparison.monthlyBalanceCents ?? null,
      oneTimeCostCents: sessionAnalysisComparison.oneTimeCostCents ?? null,
      monthlySavingsTargetCents: sessionAnalysisComparison.monthlySavingsTargetCents ?? null,
      monthlySavingsDifferenceCents: sessionAnalysisComparison.monthlySavingsDifferenceCents ?? null,
      monthsEquivalent: sessionAnalysisComparison.equivalentMonths ?? null,
      persisted: sessionAnalysisComparison.persisted ?? false
    } : null,
    conversation: turnEvidence,
    failure
  };
  await writeFile(path.join(path.dirname(store.filePath), "synthetic-evaluation.json"),
    JSON.stringify(progress, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
}

function onSignal() {
  abortSignal = true;
  abortController.abort(new Error("即時合成測試已取消。"));
}
process.on("SIGINT", onSignal);
process.on("SIGTERM", onSignal);

try {
  await mkdir(authDir, { recursive: true });
  await copyFile(path.join(authSource, "chatgpt-credentials.dpapi"), path.join(authDir, "chatgpt-credentials.dpapi"));
  await copyFile(path.join(authSource, "chatgpt-registration.json"), path.join(authDir, "chatgpt-registration.json"));
  service = createChatGPTPlanService({ dataDirectory: authDir, fetchImpl: safeFetch, timeoutMs: 45_000 });
  await service.connection.initialize();
  const model = createConsentManagedModel(service.model);
  liveConsentModel = model;
  service.connection.bindConsentModel(model);
  model.setConsent(true);
  console.log(JSON.stringify({ event: "live-model", status: service.connection.status() }));

  planWorkspace = await createPlanWorkspace(retainedDataDirectory);
  const retainedPlan = await planWorkspace.createPlan(planDisplayName);
  planId = retainedPlan.planId;
  const activated = await planWorkspace.activatePlan(planId);
  if (!activated) throw new Error("無法選取剛建立的本機合成計劃。");
  store = planWorkspace.store;
  console.log(JSON.stringify({
    event: "fresh-plan-created",
    planId,
    displayName: planDisplayName,
    revisionNumber: 0,
    isolated: true,
    persisted: true,
    dataDirectory: retainedDataDirectory,
    planFile: store.filePath
  }));

  await service.connection.ensureRequestedModelAvailable();
  if (service.model.modelId !== "gpt-6-luna" || service.model.reasoningEffort !== "high") {
    throw new Error("即時合成測試只接受 gpt-6-luna（high）。");
  }

  const candidates = { current: null, scenario: null, actual: null };
  catalog = createCapabilityCatalog({
    store,
    getCandidate: () => candidates.current,
    setCandidate: (candidate) => { candidates.current = candidate; },
    getScenarioCandidate: () => candidates.scenario,
    setScenarioCandidate: (candidate) => { candidates.scenario = candidate; },
    getActualCandidate: () => candidates.actual,
    setActualCandidate: (candidate) => { candidates.actual = candidate; }
  });
  executed = [];
  const execute = catalog.execute.bind(catalog);
  catalog.execute = async (capabilityId, input, context) => {
    let envelope;
    try {
      envelope = await execute(capabilityId, input, context);
    } catch (error) {
      const call = {
        capabilityId,
        status: error?.status ?? "error",
        resultType: "capability-error",
        resultStatus: error?.status ?? null,
        platformMessage: typeof error?.message === "string" ? error.message : null,
        arguments: safeToolInputSummary(capabilityId, input)
      };
      executed.push(call);
      await persistProgress();
      console.log(JSON.stringify({ event: "advisor-tool", ...call }));
      throw error;
    }
    const call = {
      capabilityId,
      status: envelope.status ?? null,
      resultType: envelope.result?.type ?? null,
      resultStatus: envelope.result?.status ?? null,
      platformMessage: envelope.result?.type === "capability-error" ? envelope.result.message ?? null : null,
      arguments: safeToolInputSummary(capabilityId, input)
    };
    executed.push(call);
    await persistProgress();
    console.log(JSON.stringify({ event: "advisor-tool", ...call }));
    return envelope;
  };
  const advisor = createAdvisorRuntime({ model, catalog });

  const opening = parsePersonaJson((await completeSyntheticPersona({
    systemPrompt: personaSystemPrompt + "\n\n現在開始對話。請依 openingGuidance 寫第一句；usefulness_score 設 null，action 設 other，revealed_fields 留空，done 設 false。",
    messages: [{ role: "user", content: "請開始與財務顧問對話。只輸出指定 JSON。" }],
    signal: abortController.signal
  })).message);
  let clientMessage = opening.utterance;
  if (!clientMessage.trim()) throw new Error("合成客戶沒有提供開場對話。");

  while (clientMessage && interactionCount < MAX_CONVERSATION_ACTIONS) {
    if (abortSignal) throw new Error("即時合成測試已取消。");
    interactionCount += 1;
    const newlyDisclosedThisTurn = [];
    for (const [fieldId, fact] of Object.entries(persona.facts)) {
      if (clientMessage.includes(fact.displayToken) && !clientRevealedFields.has(fieldId)) {
        clientRevealedFields.add(fieldId);
        newlyDisclosedThisTurn.push(fieldId);
      }
    }
    const priorHistory = [...transcript];
    transcript.push({ role: "user", content: clientMessage });
    const advisorTurn = await advisor.startIntent(clientMessage, {
      planId,
      runId: "run-" + randomUUID(),
      currentUserText: clientMessage,
      history: priorHistory,
      recentSessionAnalysis: sessionAnalysis,
      signal: abortController.signal,
      ...(formVisible && currentFormValues ? {
        currentFormValues,
        sourceByField: currentDraftSources
      } : {})
    });
    const advisorMessage = advisorTurn.final?.text ?? "";
    transcript.push({ role: "assistant", content: advisorMessage });
    if (advisorTurn.form) {
      formVisible = true;
      latestPrefill = { ...latestPrefill, ...(advisorTurn.prefill ?? {}) };
      const snapshot = await store.getSnapshot();
      const formState = mergePrefillWithCurrentForm(currentFormValues, currentDraftSources, advisorTurn.prefill ?? {}, advisorTurn.runId, snapshot.facts ?? {});
      currentFormValues = formState.values;
      currentDraftSources = formState.sourceByField;
    } else if (advisorTurn.formPatch) {
      formVisible = true;
      latestPrefill = { ...latestPrefill, ...(advisorTurn.formPatch.prefill ?? {}) };
      currentFormValues = formValuesFromDraftResult(advisorTurn.formPatch.values);
      currentDraftSources = structuredClone(advisorTurn.formPatch.sourceByField ?? currentDraftSources);
    }
    if (advisorTurn.actualObservationForm) actualObservationFormVisible = true;
    for (const item of advisorTurn.toolResults ?? []) {
      if (item.result?.type === "conversation-fact-save" && item.result.status === "saved") {
        savedAnalysis = null;
        sessionAnalysis = null;
        sessionAnalysisComparison = null;
      }
      if (["intake.save_conversation_facts", "household.save_member_from_conversation"].includes(item.capabilityId) &&
          ["saved", "already_saved"].includes(item.result?.status)) sessionAnalysis = null;
      if (item.capabilityId === "finance.compare_session_analysis_targets" &&
          item.result?.type === "session-analysis-comparison") sessionAnalysisComparison = item.result;
      if (item.capabilityId === "finance.project_monthly_cashflow" && item.result?.type === "cashflow-analysis") {
        savedAnalysis = item.result;
      } else if (item.result?.type === "analysis-explanation" && item.result.status === "available") {
        savedAnalysis = { ...item.result, persisted: true };
      }
      if (item.capabilityId === "canvas.add_session_note" && item.result?.note) {
        visibleSessionNotes = [...visibleSessionNotes.filter((note) => note.noteId !== item.result.note.noteId), item.result.note];
      } else if (item.capabilityId === "canvas.list_session_notes" && Array.isArray(item.result?.notes)) {
        visibleSessionNotes = item.result.notes;
      } else if (item.capabilityId === "canvas.delete_session_note" && item.result?.deleted) {
        visibleSessionNotes = visibleSessionNotes.filter((note) => note.noteId !== item.result.noteId);
      }
    }
    const snapshot = await store.getSnapshot();
    const tools = (advisorTurn.toolResults ?? []).map(summarizeVisibleToolResult);
    const record = {
      turn: interactionCount,
      clientMessage,
      newlyDisclosedFields: newlyDisclosedThisTurn,
      advisorReply: advisorMessage,
      tools,
      revisionNumber: snapshot.plan.revisionNumber,
      savedFieldIds: Object.keys(snapshot.facts ?? {}),
      formVisible,
      actualObservationFormVisible,
      prefilledFields: Object.keys(latestPrefill)
    };
    turnEvidence.push(record);
    await persistProgress();
    console.log(JSON.stringify({ event: "conversation-turn", ...record }));

    const personaPrompt = [
      "顧問剛才的回覆是：" + advisorMessage,
      "這次顧問工具結果摘要：" + JSON.stringify(tools),
      "目前本機已保存欄位 ID：" + JSON.stringify(Object.keys(snapshot.facts ?? {})),
      "你在 Canvas 看到：" + JSON.stringify(syntheticCanvasSummary({
        budgetFormVisible: formVisible,
        actualObservationFormVisible,
        prefill: latestPrefill,
        analysis: savedAnalysis ?? sessionAnalysis,
        analysisComparison: sessionAnalysisComparison,
        currentFormValues,
        actualObservations: snapshot.actualObservations ?? [],
        sessionNotes: visibleSessionNotes
      })),
      '請評分這次回覆是否有用，記下你要採取的 action，然後寫下一句自然的客戶回覆。只按顧問有問或你現在有需要的內容逐步透露背景。若資料已足夠且沒有其他問題，可設 done=true、utterance=""。只輸出 JSON。'
    ].join("\n");
    const evaluation = parsePersonaJson((await completeSyntheticPersona({
      systemPrompt: personaSystemPrompt,
      messages: [...transcript.slice(-40), { role: "user", content: personaPrompt }],
      signal: abortController.signal
    })).message);
    const announcedNextTurnFields = evaluation.revealed_fields.filter((fieldId) =>
      Object.hasOwn(persona.facts, fieldId) && evaluation.utterance.includes(persona.facts[fieldId].displayToken)
    );
    record.clientEvaluation = {
      usefulnessScore: evaluation.usefulness_score,
      informationUseful: evaluation.information_useful ?? "",
      intendedAction: evaluation.action ?? "other",
      actionReason: evaluation.action_reason ?? "",
      nextUtteranceDisclosedFields: announcedNextTurnFields,
      nextUtteranceRevealNotVerified: evaluation.revealed_fields.filter((fieldId) => !announcedNextTurnFields.includes(fieldId)),
      done: evaluation.done
    };
    await persistProgress();
    console.log(JSON.stringify({ event: "synthetic-client-evaluation", turn: interactionCount, ...record.clientEvaluation }));

    if (evaluation.action === "click_analysis_only" && formVisible && !sessionAnalysis) {
      if (interactionCount >= MAX_CONVERSATION_ACTIONS) break;
      interactionCount += 1;
      const values = Object.fromEntries(Object.entries(currentFormValues ?? {}).map(([fieldId, value]) => [fieldId, {
        ...value,
        effectiveMonth: value.effectiveMonth ?? null
      }]));
      const sourceByField = structuredClone(currentDraftSources);
      formVisible = false;
      currentFormValues = null;
      currentDraftSources = {};
      const analysisRunId = "run-" + randomUUID();
      const result = await execute("finance.analyze_session_form", {
        formId: "family-budget-v2",
        values
      }, {
        planId,
        runId: analysisRunId,
        currentUserText: transcript.filter((item) => item.role === "user").map((item) => item.content).join("\n"),
        explicitUserAction: true,
        sourceByField
      });
      sessionAnalysis = result.result;
      sessionAnalysisComparison = null;
      const evidence = sessionAnalysis?.evidence ?? null;
      const analysisSummary = {
        type: sessionAnalysis?.type ?? null,
        persisted: sessionAnalysis?.persisted ?? null,
        coverage: evidence?.coverage ?? null,
        missingFields: evidence?.missingFields?.map((field) => field.label) ?? [],
        currentCents: evidence?.current?.valueCents ?? null,
        proposedCents: evidence?.proposed?.valueCents ?? evidence?.valueCents ?? null,
        rentChangeCents: evidence?.rentChangeCents ?? null
      };
      record.actionTaken = { turn: interactionCount, actor: "synthetic client using Canvas button", action: "finance.analyze_session_form", ...analysisSummary };
      console.log(JSON.stringify({ event: "client-canvas-action", ...record.actionTaken }));

      const explanation = await model.complete({
        phase: "explain_analysis",
        text: "請用簡單、專業的廣東話說明 Canvas 上剛完成的本次分析。",
        toolResult: result,
        history: transcript,
        toolResults: advisorTurn.toolResults.map((item) => ({
          name: item.capabilityId.replace(/[^A-Za-z0-9_-]/gu, "_"),
          value: { status: item.status ?? "ok", result: item.result }
        })),
        tools: [],
        toolChoice: "none",
        signal: abortController.signal
      });
      const explanationText = explanation.message ?? "";
      transcript.push({ role: "assistant", content: explanationText });
      const postActionRecord = { turn: interactionCount, syntheticAction: "只供本次分析", advisorReply: explanationText, tools: ["finance.analyze_session_form"], analysis: analysisSummary };
      turnEvidence.push(postActionRecord);
      await persistProgress();
      console.log(JSON.stringify({ event: "analysis-explanation", ...postActionRecord }));

      if (interactionCount >= MAX_CONVERSATION_ACTIONS) break;
      const postActionPrompt = [
        "顧問剛才就本次試算的回覆是：" + explanationText,
        "Canvas 上可見的計算結果摘要是：" + JSON.stringify(analysisSummary),
        "請像客戶一樣評分這段說明是否有用、記下你會採取甚麼 action，並決定是否還要問一個問題。只輸出指定 JSON。"
      ].join("\n");
      const afterAnalysis = parsePersonaJson((await completeSyntheticPersona({
        systemPrompt: personaSystemPrompt,
        messages: [...transcript.slice(-40), { role: "user", content: postActionPrompt }],
        signal: abortController.signal
      })).message);
      postActionRecord.clientEvaluation = {
        usefulnessScore: afterAnalysis.usefulness_score,
        informationUseful: afterAnalysis.information_useful ?? "",
        intendedAction: afterAnalysis.action ?? "other",
        actionReason: afterAnalysis.action_reason ?? "",
        newlyRevealedFields: [],
        done: afterAnalysis.done
      };
      await persistProgress();
      console.log(JSON.stringify({ event: "synthetic-client-evaluation", ...postActionRecord.clientEvaluation }));
      if (afterAnalysis.done) break;
      clientMessage = afterAnalysis.utterance;
      continue;
    }

    if (evaluation.done || !evaluation.utterance.trim()) break;
    clientMessage = evaluation.utterance;
  }

  const finalSnapshot = await store.getSnapshot();
  const scoreRows = turnEvidence.flatMap((item) => item?.clientEvaluation?.usefulnessScore
    ? [{ turn: item.turn, score: item.clientEvaluation.usefulnessScore }]
    : []);
  const acceptance = evaluateSyntheticAcceptance({
    profileId: requestedProfileId,
    scoreRows,
    executed,
    turnEvidence,
    finalSnapshot
  });
  const report = {
    event: "evaluation-summary",
    profileId: requestedProfileId,
    syntheticPersonaLabel: persona.label,
    planId,
    planDisplayName,
    retainedDataDirectory,
    retainedPlanFile: store.filePath,
    modelId: service.model.modelId,
    reasoningEffort: service.model.reasoningEffort,
    maxConversationActions: MAX_CONVERSATION_ACTIONS,
    actionsUsed: interactionCount,
    dialogueTurns: turnEvidence.length,
    toolCalls: executed,
    unavailableToolCalls: executed.filter((call) => call.status === "unavailable" || call.resultStatus === "unavailable"),
    revealedFields: [...clientRevealedFields],
    sessionAnalysis: sessionAnalysis ? {
      type: sessionAnalysis.type,
      persisted: sessionAnalysis.persisted,
      coverage: sessionAnalysis.evidence?.coverage ?? null,
      missingFields: sessionAnalysis.evidence?.missingFields?.map((field) => field.label) ?? [],
      currentCents: sessionAnalysis.evidence?.current?.valueCents ?? null,
      proposedCents: sessionAnalysis.evidence?.proposed?.valueCents ?? sessionAnalysis.evidence?.valueCents ?? null,
      rentChangeCents: sessionAnalysis.evidence?.rentChangeCents ?? null
    } : null,
    sessionAnalysisComparison: sessionAnalysisComparison ? {
      monthlyBalanceCents: sessionAnalysisComparison.monthlyBalanceCents ?? null,
      oneTimeCostCents: sessionAnalysisComparison.oneTimeCostCents ?? null,
      monthlySavingsTargetCents: sessionAnalysisComparison.monthlySavingsTargetCents ?? null,
      monthlySavingsDifferenceCents: sessionAnalysisComparison.monthlySavingsDifferenceCents ?? null,
      monthsEquivalent: sessionAnalysisComparison.equivalentMonths ?? null,
      persisted: sessionAnalysisComparison.persisted ?? false
    } : null,
    finalRevisionNumber: finalSnapshot.plan.revisionNumber,
    finalAnalysisCount: finalSnapshot.analysisCount,
    finalSavedFieldIds: Object.keys(finalSnapshot.facts ?? {}),
    turnScores: scoreRows,
    averageUsefulnessScore: scoreRows.length
      ? Number((scoreRows.reduce((sum, item) => sum + item.score, 0) / scoreRows.length).toFixed(2))
      : null,
    minimumUsefulnessScore: scoreRows.length ? Math.min(...scoreRows.map((item) => item.score)) : null,
    roundsBelowFour: scoreRows.filter((item) => item.score < 4).map((item) => item.turn),
    acceptance,
    conversation: turnEvidence,
    failure
  };
  const reportPath = path.join(path.dirname(store.filePath), "synthetic-evaluation.json");
  await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
  console.log(JSON.stringify({ ...report, conversation: undefined, reportPath }));
  if (!acceptance.passed) process.exitCode = 1;
} catch (error) {
  failure = safeChatGPTRunFailure(error) ?? (error instanceof SyntaxError ? "合成人回覆格式不正確。" : String(error?.message ?? "run failed"));
  await persistProgress("failed").catch(() => undefined);
  const partialSnapshot = store ? await store.getSnapshot().catch(() => null) : null;
  console.log(JSON.stringify({
    event: "evaluation-failure",
    message: failure,
    planId,
    planDisplayName,
    retainedDataDirectory: planWorkspace ? retainedDataDirectory : null,
    retainedPlanFile: store?.filePath ?? null,
    actionsUsed: interactionCount,
    toolCalls: executed,
    unavailableToolCalls: executed.filter((call) => call.status === "unavailable" || call.resultStatus === "unavailable"),
    turnEvidence,
    revisionNumber: partialSnapshot?.plan?.revisionNumber ?? null,
    savedFieldIds: Object.keys(partialSnapshot?.facts ?? {})
  }));
  if (store?.filePath) {
    const scoreRows = turnEvidence.flatMap((item) => item?.clientEvaluation?.usefulnessScore
      ? [{ turn: item.turn, score: item.clientEvaluation.usefulnessScore }]
      : []);
    const acceptance = evaluateSyntheticAcceptance({
      profileId: requestedProfileId,
      scoreRows,
      executed,
      turnEvidence,
      finalSnapshot: partialSnapshot ?? {}
    });
    await writeFile(path.join(path.dirname(store.filePath), "synthetic-evaluation.json"), JSON.stringify({
      event: "evaluation-failure",
      profileId: requestedProfileId,
      syntheticPersonaLabel: persona.label,
      planId,
      planDisplayName,
      modelId: service?.model?.modelId ?? null,
      reasoningEffort: service?.model?.reasoningEffort ?? null,
      actionsUsed: interactionCount,
      averageUsefulnessScore: scoreRows.length
        ? Number((scoreRows.reduce((sum, item) => sum + item.score, 0) / scoreRows.length).toFixed(2))
        : null,
      minimumUsefulnessScore: scoreRows.length ? Math.min(...scoreRows.map((item) => item.score)) : null,
      turnScores: scoreRows,
      acceptance,
      toolCalls: executed,
      conversation: turnEvidence,
      failure
    }, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
  }
  process.exitCode = 1;
} finally {
  liveConsentModel?.setConsent(false);
  process.off("SIGINT", onSignal);
  process.off("SIGTERM", onSignal);
  const base = path.resolve(root) + path.sep;
  const resolved = path.resolve(authTempRoot);
  if (resolved.startsWith(base)) await rm(resolved, { recursive: true, force: true });
}
