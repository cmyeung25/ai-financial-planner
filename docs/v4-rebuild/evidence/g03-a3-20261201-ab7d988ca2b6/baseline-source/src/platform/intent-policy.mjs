// These text patterns only drive the deterministic offline advisor fixture.
// Model-backed tool selection uses the platform tool directory and active tool schemas.
const RELATIONSHIP_WORD = "(?:子女|BB|小朋友|孩子|仔仔|囡囡|兒子|女兒|伴侶|另一半|先生|太太|丈夫|妻子|老公|老婆)";
const HOUSEHOLD_MEMBER_QUALIFIER = "(?:(?:有)?(?:一個|一位|一名|另一(?:個|位|名)|第[二三四五六七八九十\\d]+(?:個|位|名))?)?";
const EXPLICIT_RELATIONSHIP_RECORD = new RegExp(`(?:記錄|記低|記下|加入|建立|新增).{0,20}${RELATIONSHIP_WORD}(?:.{0,8}關係)?|${RELATIONSHIP_WORD}.{0,12}(?:關係記錄|家庭記錄)`, "u");
const FIRST_PERSON_RELATIONSHIP = new RegExp(`(?:我|我哋|我們)(?:個|的|嘅)?${HOUSEHOLD_MEMBER_QUALIFIER}${RELATIONSHIP_WORD}`, "u");
const THIRD_PARTY_RELATIONSHIP = new RegExp(`(?:我(?:的|個|嘅)?(?:朋友|同事|鄰居|親戚)|朋友(?:的|個|嘅)|佢(?:的|個|嘅)).{0,20}${RELATIONSHIP_WORD}`, "u");
const ACTUAL_RECORD_ACTION = /(?:記錄|記低|記下|新增|保存|登記|盤點|record|log|save)/iu;
const ACTUAL_BALANCE_SCOPE = /(?:現金(?:帳戶|戶口|餘額)|(?:銀行|儲蓄|戶口|帳戶).{0,8}(?:餘額|結餘)|(?:餘額|結餘).{0,8}(?:戶口|帳戶)|手頭現金|資產觀察|account balance|cash balance|actual asset observation)/iu;
const ACTUAL_UNCHANGED = /(?:未變|沒有變|冇變|無改變|不變|保持不變|跟上次一樣|同上次一樣|unchanged|same as last)/iu;
const CASHFLOW_CHART_REQUEST = /(?:圖表|圖形|圖像|chart|graph|visuali[sz]e)/iu;
const UNSUPPORTED_CHART_SCOPE = /(?:投資|資產|淨資產|退休|investment|portfolio|net\s*worth|retirement)/iu;
const UNSUPPORTED_CASHFLOW_TREND = /(?:multi[- ]year|多年趨勢)/iu;
const CASH_BALANCE_HISTORY_SCOPE = /(?:現金(?:帳戶|戶口|餘額|結餘)|(?:銀行|儲蓄|戶口|帳戶).{0,8}(?:餘額|結餘)|(?:餘額|結餘).{0,8}(?:戶口|帳戶)|手頭現金|cash\s+balance|account\s+balance)/iu;
const THIRD_PARTY_ACTUAL = /(?:我(?:的|個|嘅)?(?:朋友|同事|鄰居|親戚)|朋友(?:的|個|嘅)|佢(?:的|個|嘅)|(?:friend|colleague|neighbor|relative))[^。！？;\n]{0,35}(?:帳戶|戶口|餘額|結餘|balance|account)|(?:帳戶|戶口|餘額|結餘|balance|account)[^。！？;\n]{0,35}(?:朋友|同事|鄰居|親戚|佢|friend|colleague|neighbor|relative)/iu;

export function explicitlyRequestsHouseholdRelationshipRecord(text) {
  return typeof text === "string" && EXPLICIT_RELATIONSHIP_RECORD.test(text) &&
    FIRST_PERSON_RELATIONSHIP.test(text) && !THIRD_PARTY_RELATIONSHIP.test(text);
}

export function hasFirstPersonHouseholdRelationship(text) {
  return typeof text === "string" && FIRST_PERSON_RELATIONSHIP.test(text);
}

export function explicitlyRequestsActualObservation(text) {
  return typeof text === "string" && ACTUAL_RECORD_ACTION.test(text) && ACTUAL_BALANCE_SCOPE.test(text) && !THIRD_PARTY_ACTUAL.test(text);
}

export function explicitlyRequestsUnchangedActualObservation(text) {
  return explicitlyRequestsActualObservation(text) && ACTUAL_UNCHANGED.test(text);
}

export function requestedCashflowChartId(text) {
  if (typeof text !== "string" || !CASHFLOW_CHART_REQUEST.test(text)) return null;
  if (CASH_BALANCE_HISTORY_SCOPE.test(text) && /(?:趨勢|走勢|歷史|變化|trend|history|over\s+time)/iu.test(text)) {
    return UNSUPPORTED_CHART_SCOPE.test(text) ? null : "cash_balance_history";
  }
  if (UNSUPPORTED_CHART_SCOPE.test(text) || UNSUPPORTED_CASHFLOW_TREND.test(text)) return null;
  if (/(?:A\s*[\/／]\s*B|方案\s*[AB]|兩個方案|多個方案|方案(?:比較|差異|對比)|saved\s+scenario|scenario\s+comparison)/iu.test(text) &&
      /(?:收支|現金流|餘額|方案|計劃|cashflow|balance|plan|scenario)/iu.test(text)) return "scenario_balance_comparison";
  if (/(?:瀑布圖|waterfall)/iu.test(text) && /(?:收支|現金流|收入|開支|支出|cashflow|income|expense)/iu.test(text)) {
    return "cashflow_waterfall";
  }
  if (/(?:支出分類|開支分類|支出項目|開支項目|支出分布|開支分布|expense\s+categories)/iu.test(text)) {
    return "monthly_expense_breakdown";
  }
  if (/(?:拆解|分項|組成|結構|收入.{0,10}支出|收支.{0,10}(?:項目|分布|組成))/u.test(text) &&
      /(?:收支|現金流|每月餘額|收入|開支|支出|租金|cashflow|income|expense|budget)/iu.test(text)) {
    return "monthly_income_expense_breakdown";
  }
  if (/(?:收支|現金流|每月餘額|收入|開支|支出|租金|cashflow|income|expense|budget)/iu.test(text)) {
    return "cashflow_balance_comparison";
  }
  return null;
}

export const explicitlyRequestsChildRecord = explicitlyRequestsHouseholdRelationshipRecord;
