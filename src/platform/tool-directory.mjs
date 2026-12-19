import { FINANCIAL_TOOLKIT_PACKAGES } from "../domain/financial-toolkit-analysis.mjs";
import { MONTHLY_CASHFLOW_CATEGORY_IDS_BY_KIND } from "../domain/monthly-cashflow-planning.mjs";
import {
  FINANCIAL_ITEM_CATEGORY_IDS,
  FINANCIAL_ITEM_CATEGORIES_BY_KIND,
  FINANCIAL_ITEM_KIND_IDS,
  GOAL_CATEGORY_IDS,
  GOAL_PRIORITY_IDS,
  GOAL_STATUS_IDS,
  REVIEW_KIND_IDS,
  PROJECTION_METRIC_IDS
} from "../domain/financial-planning-taxonomy.mjs";

const FINANCIAL_ITEM_CATEGORY_GUIDANCE = Object.entries(FINANCIAL_ITEM_CATEGORIES_BY_KIND)
  .map(([kind, categories]) => kind + ": " + categories.join(", "))
  .join("; ");

const BUDGET_VALUE_SCHEMA = {
  type: "object", additionalProperties: false,
  properties: {
    amount: { type: "string", maxLength: 30 },
    status: { type: "string", enum: ["unknown"] },
    effectiveMonth: { type: ["string", "null"], pattern: "^\\d{4}-(0[1-9]|1[0-2])$" },
    ownerId: { type: ["string", "null"], maxLength: 120 },
    payerId: { type: ["string", "null"], maxLength: 120 }
  }
};

function budgetSubmissionParameters() {
  return {
    type: "object", additionalProperties: false, required: ["formId", "values"],
    properties: {
      formId: { type: "string", enum: ["family-budget-v2"] },
      values: {
        type: "object", additionalProperties: false,
        properties: {
          monthly_income: structuredClone(BUDGET_VALUE_SCHEMA),
          current_rent: structuredClone(BUDGET_VALUE_SCHEMA),
          target_rent: structuredClone(BUDGET_VALUE_SCHEMA),
          monthly_commitments: structuredClone(BUDGET_VALUE_SCHEMA),
          care_education: structuredClone(BUDGET_VALUE_SCHEMA)
        }
      }
    }
  };
}

const FINANCIAL_FACT_PROPERTIES = Object.freeze({
  fieldId: { type: "string", minLength: 1, maxLength: 160 },
  subjectId: { type: ["string", "null"], maxLength: 160 },
  financialItemId: { type: ["string", "null"], maxLength: 160 },
  value: { type: ["string", "boolean", "null"], maxLength: 2000 },
  unit: { type: "string", minLength: 1, maxLength: 160 },
  currency: { type: ["string", "null"], pattern: "^[A-Z]{3}$" },
  cadence: { type: ["string", "null"], enum: ["one_time", "weekly", "monthly", "quarterly", "yearly", null] },
  temporalBasis: { type: "string", minLength: 1, maxLength: 160, description: "For a fact stated as the user's present situation, use current-state. Do not label a past or future value current." },
  validFrom: { type: ["string", "null"], pattern: "^\\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\\d|3[01]))?$", description: "For supported as-is current-state facts, use null when the user speaks in present tense; the platform records today's Hong Kong date. Preserve a date or period the user explicitly stated for historical facts." },
  validTo: { type: ["string", "null"], pattern: "^\\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\\d|3[01]))?$" },
  ownerId: { type: ["string", "null"], maxLength: 160 },
  payerId: { type: ["string", "null"], maxLength: 160 }
});
const FINANCIAL_FACT_REQUIRED = Object.freeze(Object.keys(FINANCIAL_FACT_PROPERTIES));
const FINANCIAL_FACT_SOURCE_PROPERTY = Object.freeze({
  sourceExcerpt: { type: "string", minLength: 1, maxLength: 500, description: "Copy the exact user text that supports this value. The platform verifies it against the current conversation and does not store the excerpt in the financial record. Omit only when the platform can match this amount to one unique source clause." }
});

function financialFactInputSchema() {
  return {
    type: "object", additionalProperties: false, required: [...FINANCIAL_FACT_REQUIRED],
    properties: { ...structuredClone(FINANCIAL_FACT_PROPERTIES), ...structuredClone(FINANCIAL_FACT_SOURCE_PROPERTY) }
  };
}

const FINANCIAL_ITEM_PROPERTIES = Object.freeze({
  kind: { type: "string", enum: FINANCIAL_ITEM_KIND_IDS },
  category: { type: "string", enum: FINANCIAL_ITEM_CATEGORY_IDS },
  label: { type: "string", minLength: 1, maxLength: 80, pattern: "^[^\\u0000-\\u001F\\u007F]+$" },
  currency: { type: ["string", "null"], pattern: "^[A-Z]{3}$" },
  liquidityClass: { type: "string", enum: ["immediate", "short_term", "illiquid", "restricted", "unknown", "not_applicable"] },
  investabilityClass: { type: "string", enum: ["investable", "not_investable", "unknown", "not_applicable"] },
  encumbranceStatus: { type: "string", enum: ["unencumbered", "encumbered", "unknown", "not_applicable"] },
  securedByFinancialItemId: { type: ["string", "null"], maxLength: 160 }
});

function financialItemInputSchema() {
  return {
    type: "object", additionalProperties: false, required: Object.keys(FINANCIAL_ITEM_PROPERTIES),
    properties: structuredClone(FINANCIAL_ITEM_PROPERTIES)
  };
}

function balanceObservationBatchInputSchema() {
  return {
    type: "object", additionalProperties: false,
    required: ["financialItemId", "amountMinor", "currency", "asOfDate", "ownerId", "payerId"],
    properties: {
      financialItemId: { type: "string", minLength: 1, maxLength: 160 },
      amountMinor: { type: "string", pattern: "^(0|[1-9][0-9]*)$" },
      currency: { type: "string", pattern: "^[A-Z]{3}$" },
      asOfDate: { type: ["string", "null"], pattern: "^\\d{4}-\\d{2}-\\d{2}$", description: "Use null for an explicitly present-tense current balance (for example 目前／現在); the platform stamps today's Hong Kong date. For a historical balance, pass only the date the user stated." },
      ownerId: { type: ["string", "null"], maxLength: 160 },
      payerId: { type: ["string", "null"], maxLength: 160 }
    }
  };
}

export const MODEL_TOOLS = [
  {
    type: "function",
    function: {
      name: "canvas.list_session_notes",
      description: "Read short notes kept only in this conversation when the user asks to see them or clearly asks to continue a specific earlier note. Do not use for normal financial questions, saved plan facts, or questions about what data is missing.",
      parameters: { type: "object", additionalProperties: false, properties: {}, required: [] }
    }
  },
  {
    type: "function",
    function: {
      name: "canvas.add_session_note",
      description: "Use only for a separate, non-financial note when the user directly asks you to keep a note or remember those exact words for this conversation. Do not use it to summarize an ordinary conversation, store plan facts, or answer a question. Requests to check what is saved, find missing information, or review the plan are read-only: use the plan and coverage tools. A question, concern, or request to check records is not permission to create a note. Use only the user's exact words; notes are cleared when the session ends.",
      parameters: {
        type: "object",
        additionalProperties: false,
        required: ["noteText", "intentExcerpt"],
        properties: {
          noteText: { type: "string", minLength: 1, maxLength: 500 },
          intentExcerpt: { type: "string", minLength: 1, maxLength: 200, description: "Exact words from the latest user message that clearly ask to write, save, or add a note." }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "canvas.present_intake_form",
      description: "Show the approved household monthly budget form when the user clearly asks to enter or edit recurring monthly income, rent, regular expenses, or childcare and education costs, or chooses to fill several relevant values together. If they ask what information is needed, explain the relevant inputs in chat first; do not open a form just to list them. Open an empty form only when the user clearly asks to start entering data now. This form is for recurring monthly cashflow, not a dated cash-balance observation. If the user only describes a worry or has not said what decision they want, ask one short question in chat. For a simple saved-data question, answer with the coverage query first. Prefill exact supported values from the user's current or earlier messages; each sourceExcerpt must be an exact, continuous quote. Keep nearby wording that identifies the field. A single deliberate form submission records the entered values; never ask the user to review or confirm the same figures again.",
      parameters: {
        type: "object",
        additionalProperties: false,
        required: ["formId", "prefillCandidates"],
        properties: {
          formId: { type: "string", enum: ["family-budget-v2"] },
          prefillCandidates: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["fieldId", "amountCents", "sourceExcerpt"],
              properties: {
                fieldId: { type: "string", enum: ["monthly_income", "current_rent", "target_rent", "monthly_commitments", "care_education"] },
                amountCents: { type: "string" },
                sourceExcerpt: { type: "string", maxLength: 100 }
              }
            }
          }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "canvas.present_actual_observation_form",
      description: "Show the approved cash-balance form only when the user wants to enter or update a specific cash balance for a specific date. This is not for monthly cashflow, rent affordability, or recurring budget expenses; use the household monthly budget form for those. It replaces the current Canvas form, so do not open it after another input form was shown in the same turn. Do not guess a missing date, account label, amount, or account scope. A single submit records the amount without a second review step.",
      parameters: {
        type: "object",
        additionalProperties: false,
        required: ["observationAction"],
        properties: {
          observationAction: { type: "string", enum: ["record", "unchanged"] }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "canvas.present_monthly_cashflow_form",
      description: "Open the categorized monthly budget or actuals form only when the user asks to enter or edit values in a form, or has not yet provided exact values to save. If the user already supplied a list of exact monthly budget amounts, save those values directly with cashflow.record_monthly_budget_batch; do not open a blank form. Budgets are planned amounts effective from the selected month; actuals are totals for the full calendar month, never month-to-date totals. They remain separate and are compared category by category. Income IDs are salary, business, rental, investment, benefit, other, unclassified. Expense IDs are housing, daily_essentials, transport, household, childcare, education, travel, insurance, tax, debt_repayment, healthcare, subscriptions, other, unclassified. Let the user start with relevant categories and leave other fields blank; never imply every category is required. Do not use this for balances on a particular date. Amounts use the active Plan currency. Prefill a category only when the user's exact words clearly identify it and its amount; do not infer categories or pass hypothetical values into actuals. One form submission records the filled values; no second review or confirmation is required. Default a budget to the current Hong Kong month and actuals to the last completed month. If the user asks for a current-month-to-date total, explain that it cannot be compared with a full-month budget and ask whether to wait until month-end.",
      parameters: {
        type: "object",
        additionalProperties: false,
        required: ["recordKind"],
        properties: {
          recordKind: { type: "string", enum: ["budget", "actual"] },
          month: { type: "string", pattern: "^\\d{4}-(0[1-9]|1[0-2])$" },
          prefillCandidates: {
            type: "array", maxItems: 25,
            items: {
              type: "object", additionalProperties: false,
              required: ["flowType", "categoryId", "amount", "sourceExcerpt"],
              properties: {
                flowType: { type: "string", enum: ["income", "expense"] },
                categoryId: { type: "string", enum: ["salary", "business", "rental", "investment", "benefit", "housing", "daily_essentials", "transport", "household", "childcare", "education", "travel", "insurance", "tax", "debt_repayment", "healthcare", "subscriptions", "other", "unclassified"] },
                amount: { type: ["string", "null"], maxLength: 30 },
                sourceExcerpt: { type: "string", minLength: 1, maxLength: 120 }
              }
            }
          }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "household.save_member_from_conversation",
      description: "When the user's intent to add one of their own child or partner relationships is clear, save the relationship observation directly from an exact excerpt of the current message. The platform verifies the source, relationship wording, and supported details; ask first if intent or whether this is another person is unclear. Never call this tool when the current message says not to save or only use the information for this time. Never infer a name, birth date, plan inclusion, or household completeness.",
      parameters: {
        type: "object",
        additionalProperties: false,
        required: ["sourceExcerpt"],
        properties: { sourceExcerpt: { type: "string", minLength: 1, maxLength: 500 } }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "household.prepare_member_inclusion",
      description: "When the user wants to change whether one saved household member is part of this plan, prepare that change for review. Include the exact current-message excerpt. The platform checks the member and current plan version. The review card must be confirmed before the change is saved.",
      parameters: {
        type: "object",
        additionalProperties: false,
        required: ["personId", "planningInclusion", "sourceExcerpt"],
        properties: {
          personId: { type: "string", minLength: 1, maxLength: 120 },
          planningInclusion: { type: "string", enum: ["included", "excluded"] },
          sourceExcerpt: { type: "string", minLength: 1, maxLength: 300 }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "household.prepare_member_removal",
      description: "When the user wants to remove a saved household relationship, prepare that member's removal for review. Include the exact current-message excerpt. The platform checks references and the current plan version. The review card must be confirmed before removal is saved.",
      parameters: {
        type: "object",
        additionalProperties: false,
        required: ["personId", "sourceExcerpt"],
        properties: {
          personId: { type: "string", minLength: 1, maxLength: 120 },
          sourceExcerpt: { type: "string", minLength: 1, maxLength: 300 }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "intake.get_session_draft",
      description: "Read the current values and status of the budget form shown on Canvas, or a draft paused in this session. Use this when the user asks whether the form is filled or whether its inputs are ready for a one-time analysis. Clearly separate unsaved form values from facts already saved in the plan. This does not save or change plan data.",
      parameters: { type: "object", additionalProperties: false, properties: {}, required: [] }
    }
  },
  {
    type: "function",
    function: {
      name: "intake.update_session_draft",
      description: "Use only when the user explicitly corrects a value already shown in an open Canvas budget form, or clearly says that field has no value to enter. Do not use this to save newly shared facts, or when no form value needs changing. For a provided value, include status=provided and the full HKD amount as a plain string such as \"27000\". For an explicitly unknown value, use status=unknown and set amount to null. Quote the exact user words in sourceExcerpt, including enough nearby wording to identify the field and amount or missing value. Never save the plan.",
      parameters: {
        type: "object",
        additionalProperties: false,
        required: ["formId", "updates"],
        properties: {
          formId: { type: "string", enum: ["family-budget-v2"] },
          updates: {
            type: "array",
            minItems: 1,
            maxItems: 5,
            items: {
              type: "object",
              additionalProperties: false,
              required: ["fieldId", "status", "amount", "sourceExcerpt"],
              properties: {
                fieldId: { type: "string", enum: ["monthly_income", "current_rent", "target_rent", "monthly_commitments", "care_education"] },
                status: { type: "string", enum: ["provided", "unknown"] },
                amount: { type: ["string", "null"], maxLength: 30, description: "Plain HKD amount in dollars, for example 27000. Use null only when status is unknown." },
                sourceExcerpt: { type: "string", maxLength: 100, description: "Exact user wording that identifies the field and amount, or clearly says that the field is unknown. Do not pass the amount alone." }
              }
            }
          }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "finance.project_monthly_cashflow",
      description: "Calculate monthly cashflow from the current saved plan only when all required values are saved: household take-home income, target rent, other monthly commitments, and childcare/education costs. If coverage says a required value is missing, do not call this tool; use coverage or gather the missing value first. The tool can return incomplete evidence if called, but the platform will not save an incomplete analysis. This tool cannot read an open form draft. For a one-time analysis of values in an open Canvas form, let the user use the form's 'only this analysis' action. If a result for this same saved plan version already exists and the user asks to repeat or check its values or sources, use evidence.explain_current_cashflow instead of recalculating. When this tool completes a requested comparison, explain both current and proposed balances using only its exact evidence; if the user asks for the values, state them directly in chat. The platform calculates the result; never calculate it in the model.",
      parameters: { type: "object", additionalProperties: false, properties: {}, required: [] }
    }
  },
  {
    type: "function",
    function: {
      name: "finance.compare_session_analysis_targets",
      description: "Use only when a completed, session-only Canvas analysis is available and the user asks to compare its new-arrangement monthly balance with a monthly savings target, relate an explicitly stated one-time cost to that monthly balance, or both. The platform calculates the comparison from the latest typed analysis result; this tool cannot judge affordability or confirm available cash. Copy exact, continuous HKD source excerpts for each supplied target. A monthlySavingsTarget excerpt must contain 每月 or 每個月, savings wording, the HKD marker, and the amount. A oneTimeCost excerpt must contain 一次性, 一次過, or the clearly named one-off cost, plus the HKD marker and amount. Pass null for a comparison the user did not ask for. The result is temporary and is not saved to the plan.",
      parameters: {
        type: "object",
        additionalProperties: false,
        required: ["oneTimeCost", "monthlySavingsTarget"],
        properties: {
          oneTimeCost: {
            type: ["object", "null"],
            additionalProperties: false,
            required: ["amount", "sourceExcerpt"],
            properties: {
              amount: { type: "string", maxLength: 30, description: "Plain HKD amount, without currency symbols or commas." },
              sourceExcerpt: { type: "string", maxLength: 120, description: "One exact, continuous excerpt containing the one-time cost and its HKD amount." }
            }
          },
          monthlySavingsTarget: {
            type: ["object", "null"],
            additionalProperties: false,
            required: ["amount", "sourceExcerpt"],
            properties: {
              amount: { type: "string", maxLength: 30, description: "Plain HKD amount, without currency symbols or commas." },
              sourceExcerpt: { type: "string", maxLength: 120, description: "One exact, continuous excerpt containing 每月 or 每個月, savings wording, the HKD marker, and the target amount." }
            }
          }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "canvas.show_chart",
      description: "Use this when the user wants a visual chart shown on Canvas. Distinguish the goal from the display they asked for: if they ask whether a move will feel tight, how much may be left each month, or to analyze or compare a choice, they want an answer or analysis, not automatically a chart. In those cases, do the requested analysis and mention a chart as an optional next step in chat. If they ask to see a chart, graph, or visual, choose the matching type and call directly without asking again. Use monthly_income_expense_breakdown for listed monthly income and expense items, monthly_expense_breakdown for expenses only, cashflow_waterfall for the monthly income-to-balance steps, cashflow_balance_comparison for current versus proposed rent, scenario_balance_comparison for saved scenarios, and cash_balance_history for dated cash observations. Canvas can display one item at a time: do not call this after an input form has appeared in the current turn. For every chart except cash_balance_history, pass only chartId. For cash_balance_history, add a cash scope or account label only if the user named it. The platform checks the saved data and shows any missing items or source choices on Canvas. Never provide chart values.",
      parameters: {
        type: "object",
        additionalProperties: false,
        required: ["chartId"],
        properties: {
          chartId: { type: "string", enum: [
            "cashflow_balance_comparison",
            "monthly_income_expense_breakdown",
            "cashflow_waterfall",
            "monthly_expense_breakdown",
            "scenario_balance_comparison",
            "cash_balance_history"
          ] },
          scopeId: { type: ["string", "null"], enum: ["single_cash_account", "cash_on_hand", null], description: "Use only with cash_balance_history, and only when the user named the cash scope. Null means no scope was chosen." },
          accountLabel: { type: ["string", "null"], maxLength: 80, description: "Use only with cash_balance_history when the user named a particular account. Never add this to income, expense, cashflow, rent, or scenario charts." }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "evidence.explain_current_cashflow",
      description: "Read an existing saved monthly cashflow calculation from the current plan and return its deterministic result and field sources. Use when the user asks to restate, confirm, or explain the current-versus-proposed balances or their sources. Do not recalculate an existing result. Do not use this to check which facts were saved or missing; use planning.get_coverage for that. Do not use it to analyze a new draft or explain a one-time session analysis. If no saved analysis exists for the current plan version, this returns unavailable. This is read-only and never saves or changes the plan.",
      parameters: { type: "object", additionalProperties: false, properties: {}, required: [] }
    }
  },
  {
    type: "function",
    function: {
      name: "planning.get_scope",
      description: "Read the current local plan scope and explicitly recorded household participants. Return unknown states as unknown; never infer a complete household.",
      parameters: { type: "object", additionalProperties: false, properties: {}, required: [] }
    }
  },
  {
    type: "function",
    function: {
      name: "cashflow.get_monthly_overview",
      description: "Read the saved category-by-category budget and actual overview for one month. Budgets are the latest saved plan effective by that month; actuals belong only to the exact completed month and represent its full calendar-month total, never month-to-date. Use it when the user asks how spending compares with their plan, what is recorded for a month, or wants a read-only review. Explain that missing categories are unrecorded, never zero; arithmetic variance is not a judgement about suitable spending or financial health. Do not total across categories or currencies, infer household completeness, or save data.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: { month: { type: "string", pattern: "^\\d{4}-(0[1-9]|1[0-2])$" } },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "cashflow.capture_pending_expenses",
      description: "Capture each genuinely new, clearly named monthly expense when it is not yet clear whether it is a planned budget or completed actual spending. Keep one item per source line and preserve its exact label and source excerpt. The platform parses the amount and any explicitly stated currency from that excerpt; do not send a separate amount or invent currency. On later turns, read cashflow.list_pending_expenses before capturing. If the user repeats or rephrases an existing line to clarify amount, currency, period, purpose or scope, continue with the existing capture and scope IDs rather than creating another. If the same source arrives in a new message and it is unclear whether it refers to an existing item or a distinct transaction, leave it unresolved and ask one focused question. Pending items are not budgets, actuals, or calculation inputs. After a genuinely new capture, open a scope using the returned IDs. Then prepare the question to display. On the answer, resolve only the scoped items with cashflow.resolve_expense_purpose_scope; that tool handles budgets, actuals, mixed answers and currency-only replies. Do not use the legacy budget-only tool for pending captures. Never omit an amount because its type is unclear.",
      parameters: {
        type: "object", additionalProperties: false, required: ["items"], properties: {
          items: { type: "array", minItems: 1, maxItems: 25, items: {
            type: "object", additionalProperties: false, required: ["label", "sourceExcerpt"], properties: {
              label: { type: "string", minLength: 1, maxLength: 120 },
              sourceExcerpt: { type: "string", minLength: 1, maxLength: 320 }
            }
          } }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "cashflow.list_pending_expenses",
      description: "Read current-conversation pending monthly expense captures and their open or most recent resolved purpose scopes. Use returned capture IDs and scope IDs when the user answers, corrects, or resumes a clarification; resolved items may be reopened only to correct their existing classification. Pending items are not budgets, actuals, or calculation inputs.",
      parameters: { type: "object", additionalProperties: false, properties: {}, required: [] }
    }
  },
  {
    type: "function",
    function: {
      name: "cashflow.open_expense_purpose_scope",
      description: "Open a traceable budget-versus-actual clarification for the exact pending expense capture IDs you intend to ask about. Use only IDs returned by cashflow.capture_pending_expenses or cashflow.list_pending_expenses. The platform binds the scope to this user message and current capture versions. Before your final reply asks about this scope, call cashflow.prepare_expense_purpose_followup with this exact scope ID and the exact question wording that will appear in your final reply. Do not classify or save anything in this tool. Unknown or ambiguous item references must stay outside the scope.",
      parameters: { type: "object", additionalProperties: false, required: ["captureIds"], properties: {
        captureIds: { type: "array", minItems: 1, maxItems: 25, uniqueItems: true, items: { type: "string", minLength: 1, maxLength: 160 } }
      } }
    }
  },
  {
    type: "function",
    function: {
      name: "cashflow.prepare_expense_purpose_followup",
      description: "Prepare one natural-language question for an existing unresolved expense-purpose scope. Use its exact scopeId and write the actual question text you want the user to see. A successful preparation grants no write permission; the scope can be resolved only after the platform appends and links an assistant message to it. Call this after opening a scope and whenever an answer leaves a real blocker. It does not change financial records.",
      parameters: { type: "object", additionalProperties: false, required: ["scopeId", "questionText"], properties: {
        scopeId: { type: "string", minLength: 1, maxLength: 160 },
        questionText: { type: "string", minLength: 8, maxLength: 240 }
      } }
    }
  },
  {
    type: "function",
    function: {
      name: "cashflow.resolve_expense_purpose_scope",
      description: "Resolve one existing expense clarification scope using your understanding of the user's current answer and full conversation context. Include each item whose meaning is clear; use purpose=null when the user only clarifies currency or the purpose remains unclear. currencyExcerpt must be an exact span from the current user message and is used only to update that capture's currency. Use the exact capture IDs and scope ID returned by the platform. The platform restricts writes to current scope/version, preserves original amount and label, prevents duplicate active records, and saves budget/actual records separately. If a currency is still unknown, purpose stays pending and the tool reports the exact rows that need currency. Do not resolve unrelated or stale items; do not infer from a previous question when the current answer changes topic.",
      parameters: { type: "object", additionalProperties: false, required: ["scopeId", "items"], properties: {
        scopeId: { type: "string", minLength: 1, maxLength: 160 },
        items: { type: "array", minItems: 1, maxItems: 25, items: {
          type: "object", additionalProperties: false, required: ["captureId", "purpose", "categoryId", "currencyExcerpt"], properties: {
            captureId: { type: "string", minLength: 1, maxLength: 160 },
            purpose: { type: ["string", "null"], enum: ["budget", "actual", null] },
            categoryId: { type: ["string", "null"], enum: ["housing", "daily_essentials", "transport", "household", "childcare", "education", "travel", "insurance", "tax", "debt_repayment", "healthcare", "subscriptions", "other", "unclassified", null] },
            currencyExcerpt: { type: ["string", "null"], minLength: 1, maxLength: 120 }
          }
        } }
      } }
    }
  },
  {
    type: "function",
    function: {
      name: "cashflow.record_monthly_actual",
      description: "Record one explicit HKD monthly expense total for a finished month. Copy the complete current declaration including month and amount in sourceExcerpt. Never use for quotes, single purchases, corrections, hypothetical amounts, budgets or pending scopes. Address any accompanying advice separately.",
      parameters: {type:"object",additionalProperties:false,required:["month","categoryId","sourceExcerpt"],properties:{
        month:{type:"string",description:"YYYY-MM"},categoryId:{type:"string",enum:MONTHLY_CASHFLOW_CATEGORY_IDS_BY_KIND.expense},
        sourceExcerpt:{type:"string",minLength:1,maxLength:320}
      }}
    }
  },
  {
    type: "function",
    function: {
      name: "cashflow.record_monthly_budget_batch",
      description: "Save explicit categorized monthly budgets when the user states them directly in the current request. For any existing pending expense capture, do not resolve or save it with this legacy budget-only tool; first read its scope and use cashflow.resolve_expense_purpose_scope, which supports both budgets and actuals. Copy each exact sourceExcerpt, omit amount, and reuse the stored amount parsed from that excerpt. Preserve each named line as its own customLabel when needed. When the user answers the immediately preceding currency question, reuse its exact text in currencyClarificationExcerpt. If these explicit budget amounts omit currency, bind the immediately preceding currency question to currencyClarificationExcerpt. Use only for a clear planned budget, never actual spending or a hypothetical. Do not ask users to re-enter saved amounts or confirm successful saving. Annual travel is a separate yearly FinancialFact.",
      parameters: {
        type: "object",
        additionalProperties: false,
        required: ["entries"],
        properties: {
          currencyClarificationExcerpt: { type: "string", minLength: 1, maxLength: 120 },
          sharedCurrencyExcerpt: { type: "string", minLength: 1, maxLength: 160 },
          purposeClarificationExcerpt: { type: "string", minLength: 1, maxLength: 160 },
          entries: {
            type: "array", minItems: 1, maxItems: 25,
            items: {
              type: "object", additionalProperties: false,
              required: ["flowType", "categoryId", "customLabel", "sourceExcerpt"],
              properties: {
                flowType: { type: "string", enum: ["expense"] },
                categoryId: { type: "string", enum: ["housing", "daily_essentials", "transport", "household", "childcare", "education", "travel", "insurance", "tax", "debt_repayment", "healthcare", "subscriptions", "other", "unclassified"] },
                customLabel: { type: ["string", "null"], maxLength: 80 },
                amount: { type: "string", maxLength: 30, description: "Optional legacy field; platform derives the authoritative amount from sourceExcerpt. Omit this when resolving a saved pending capture." },
                sourceExcerpt: { type: "string", minLength: 1, maxLength: 320 },
                captureId: { type: "string", minLength: 1, maxLength: 160 }
              }
            }
          }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "planning.get_coverage",
      description: "Use when the user asks what monthly budget fields or financial profile records exist, what is missing, or whether data is ready for an analysis. This returns the versioned five-field monthly-budget dictionary, required-input coverage for that narrow budget candidate only, and an inventory of saved generic facts/items/observations. The registeredFinancialFactFieldInventory shows each registered field's saved generic FinancialFact state (recorded, explicitly_unknown, mixed, not_recorded, or scenario_only) without exposing amounts; it describes only planning.financialFacts, while monthly budget candidate values are reported separately. Neither dictionary is a holistic checklist; inventory state alone must not trigger data collection. The item inventory groups active items by kind/category and shows whether each has a compatible linked BalanceObservation or current-flow Fact; this is record presence, not a missing-data checklist. Budget-candidate requirements are not a holistic financial-profile checklist. Declared validity periods are compared with the Hong Kong as-of date; source freshness remains not_assessed without a field-specific policy. Candidate input coverage is not finance approval or recommendation readiness. Facts outside all registered financial dictionaries are marked unregistered. Holistic profile completeness is not_assessed, and its separate inputRequirementCoverage only uses registered selectors in an approved holistic_review policy. Holistic and per-goal FinancialFact, FinancialItem and BalanceObservation coverage use a unique, effective, approved policy bound to the relevant field dictionary and applicable jurisdiction; this build has no approved policy instances. A latest BalanceObservation does not establish freshness. Even when required inputs are covered, calculation readiness is separate. Do not infer readiness from record counts. Use plan.get_assets_liabilities to inspect saved item labels, classifications and balance observations. Use plan.get_revision for exact saved budget values and their source. Do not use for a one-time Canvas analysis or temporary scenario already discussed. Do not infer household completeness, financial health or totals; show not-recorded separately from zero.",
      parameters: { type: "object", additionalProperties: false, properties: {}, required: [] }
    }
  },
  {
    type: "function",
    function: {
      name: "planning.get_goals",
      description: "Read the plan's goal-discovery state and user-confirmed goals. An empty goal list does not mean the user has no goals. Do not infer or create goals from memory, notes, or conversation history.",
      parameters: { type: "object", additionalProperties: false, properties: {}, required: [] }
    }
  },
  {
    type: "function",
    function: {
      name: "planning.get_goal_history",
      description: "Read a bounded page of confirmed revisions for one saved Goal when the user asks what changed over time or a prior review references an older goal version. Results are newest first; use the returned cursor for older revisions. Do not infer changes from conversation transcripts.",
      parameters: {
        type: "object", additionalProperties: false, required: ["goalId"],
        properties: {
          goalId: { type: "string", minLength: 1, maxLength: 160 },
          limit: { type: "integer", minimum: 1, maximum: 50 },
          beforeRevisionNumber: { type: "integer", minimum: 1 }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "planning.get_goal_review_history",
      description: "Read a bounded page of saved review sessions explicitly linked to one Goal when the user asks what was discussed, decided, or accepted for that goal over time. It returns only decisions and accepted actions explicitly linked to this Goal, plus linked Goal revision and Projection references. It never includes chat transcripts or infers real-world progress. Results are newest first; use both returned cursor fields for older reviews.",
      parameters: {
        type: "object", additionalProperties: false, required: ["goalId"],
        properties: {
          goalId: { type: "string", minLength: 1, maxLength: 160 },
          limit: { type: "integer", minimum: 1, maximum: 50 },
          beforeStartedAt: { type: "string", format: "date-time" },
          beforeReviewSessionId: { type: "string", minLength: 1, maxLength: 160 }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "planning.update_goal_discovery_state",
      description: "Prepare a change to whether goals have not been discussed, are being explored, there are none for now, or this plan is goal-led. Use only the user's explicit choice; this is saved only after user confirmation.",
      parameters: { type: "object", additionalProperties: false, required: ["state"], properties: { state: { type: "string", enum: ["not_discussed", "exploring", "none_for_now", "goal_led"] } } }
    }
  },
  {
    type: "function",
    function: {
      name: "goals.prepare",
      description: "Prepare a session-only goal draft after the user expresses a direction they want to track. A goal is optional and a plan may have several. Do not save it or imply confirmation; show the interpreted description and unknown details for the user to review.",
      parameters: {
        type: "object", additionalProperties: false,
        required: ["description", "category", "priority", "targetPeriod", "financialTarget"],
        properties: {
          description: { type: "string", minLength: 1, maxLength: 2000 },
          category: { type: ["string", "null"], enum: [...GOAL_CATEGORY_IDS, null] },
          priority: { type: ["string", "null"], enum: [...GOAL_PRIORITY_IDS, null] },
          targetPeriod: { type: ["object", "null"], additionalProperties: false, required: ["start", "end", "precision", "certainty"], properties: {
            start: { type: ["string", "null"], pattern: "^\\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12][0-9]|3[01]))?$" },
            end: { type: ["string", "null"], pattern: "^\\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12][0-9]|3[01]))?$" },
            precision: { type: "string", enum: ["exact_date", "month", "year", "range", "unknown"] },
            certainty: { type: "string", enum: ["confirmed", "estimate", "assumption", "unknown", "declined"] }
          } },
          financialTarget: { type: ["object", "null"], additionalProperties: false, required: ["measure", "amountMinor", "currency", "asOfDate", "cadence", "capitalMetric"], properties: {
            measure: { type: "string", enum: ["one_time_cost", "recurring_cashflow", "capital_level", "debt_balance", "other"] },
            amountMinor: { type: "string", pattern: "^(0|[1-9][0-9]*)$" }, currency: { type: "string", pattern: "^[A-Z]{3}$" },
            asOfDate: { type: ["string", "null"], pattern: "^\\d{4}-(0[1-9]|1[0-2])(-(0[1-9]|[12][0-9]|3[01]))?$" },
            cadence: { type: ["string", "null"], enum: ["one_time", "weekly", "monthly", "quarterly", "yearly", null] },
            capitalMetric: { type: ["string", "null"], enum: [...PROJECTION_METRIC_IDS, null] }
          } }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "goals.confirm",
      description: "Save a reviewed goal draft only when the user explicitly confirms it. This capability is invoked by the confirmation surface, not by the model on its own.",
      parameters: { type: "object", additionalProperties: false, required: ["draftId"], properties: { draftId: { type: "string", minLength: 1, maxLength: 160 } } }
    }
  },
  {
    type: "function",
    function: {
      name: "goals.revise",
      description: "Append a new revision to an existing user-confirmed goal after the user reviews and confirms the changes. Dependencies must refer to saved goals in this plan and the current goal dependency graph must remain acyclic. Never overwrite the revision used by an earlier projection.",
      parameters: { type: "object", additionalProperties: false, required: ["goalId", "expectedGoalRevisionId", "revision"], properties: {
        goalId: { type: "string", minLength: 1, maxLength: 160 }, expectedGoalRevisionId: { type: "string", minLength: 1, maxLength: 160 },
        revision: { type: "object", additionalProperties: false, required: ["description", "category", "status", "priority", "targetPeriod", "financialTarget", "relatedPersonIds", "dependsOnGoalIds"], properties: {
          description: { type: "string", minLength: 1, maxLength: 2000 },
          category: { type: ["string", "null"], enum: [...GOAL_CATEGORY_IDS, null] },
          status: { type: "string", enum: GOAL_STATUS_IDS },
          priority: { type: ["string", "null"], enum: [...GOAL_PRIORITY_IDS, null] },
          targetPeriod: { type: ["object", "null"] }, financialTarget: { type: ["object", "null"] },
          relatedPersonIds: { type: "array", uniqueItems: true, items: { type: "string" } },
          dependsOnGoalIds: { type: "array", uniqueItems: true, items: { type: "string" }, description: "Explicit user-confirmed dependencies; the current Goal dependency graph must remain acyclic." }
        } }
      } }
    }
  },
  {
    type: "function",
    function: {
      name: "reviews.start",
      description: "Start a review session when the user asks to begin planning, return for a review, discuss a life event, review a goal, or update data. A review can have no goal. The platform links the current plan and conversation.",
      parameters: { type: "object", additionalProperties: false, required: ["kind", "focus"], properties: {
        kind: { type: "string", enum: REVIEW_KIND_IDS },
        focus: { type: ["string", "null"], maxLength: 2000 }
      } }
    }
  },
  {
    type: "function",
    function: {
      name: "reviews.list",
      description: "Read completed and open review sessions, including confirmed summaries and next steps, when continuing a prior planning review. If the relevant review is not on the first page, follow nextCursor with both cursor fields. Do not include full conversation transcripts.",
      parameters: { type: "object", additionalProperties: false, properties: {
        limit: { type: "integer", minimum: 1, maximum: 50 },
        beforeStartedAt: { type: "string", format: "date-time" },
        beforeReviewSessionId: { type: "string", minLength: 1, maxLength: 160 }
      }, required: [] }
    }
  },
  {
    type: "function",
    function: {
      name: "reviews.compare_plan_data",
      description: "When the user asks what changed since a completed review, compare that review's saved end PlanRevision with the current PlanRevision. This compares PlanRevision fields, the legacy monthly budget, household scope, pinned generic FinancialFacts, FinancialItem revisions, eligible latest BalanceObservations, and categorized monthly budget/actual records pinned by those revisions. Legacy revisions without a relevant snapshot return that component as unavailable. Use reviews.compare_progress for linked Goal revisions and ActionItem status history when relevant; use projection.list for saved ProjectionRuns. Do not calculate totals or financial performance; category changes are record comparisons, not judgements about suitable spending or freshness.",
      parameters: { type: "object", additionalProperties: false, properties: {
        reviewSessionId: { type: "string", minLength: 1, maxLength: 160 }
      }, required: ["reviewSessionId"] }
    }
  },
  {
    type: "function",
    function: {
      name: "reviews.compare_progress",
      description: "When the user returns to a completed review and asks what changed in their goals or accepted actions, compare only Goal revisions explicitly linked to that review and saved ActionItem status history since its completion. Goals outside the baseline and newly added Goals are counted separately. Goal changes use a stable page cursor; if a relevant changed Goal is not in the current page, follow goals.page.nextCursor with beforeGoalId. Newly added Goal details are not included; use planning.get_goals only when the user asks which ones. Action changes use their own stable pages; if a relevant action is not in the current page, follow actions.page.nextCursor with both cursor fields. A single action shows at most 50 status events and marks truncation. Do not infer real-world progress, financial impact, feasibility, or health.",
      parameters: { type: "object", additionalProperties: false, properties: {
        reviewSessionId: { type: "string", minLength: 1, maxLength: 160 },
        goalLimit: { type: "integer", minimum: 1, maximum: 50 },
        beforeGoalId: { type: "string", minLength: 1, maxLength: 160 },
        limit: { type: "integer", minimum: 1, maximum: 100 },
        beforeCreatedAt: { type: "string", format: "date-time" },
        beforeActionItemId: { type: "string", minLength: 1, maxLength: 160 }
      }, required: ["reviewSessionId"] }
    }
  },
  {
    type: "function",
    function: {
      name: "action_items.list",
      description: "Read user-confirmed follow-up actions across reviews when the user asks what they agreed to do, what remains open, or wants to resume a prior next step. If a relevant action is not on the first page, follow nextCursor with both cursor fields. Distinguish saved actions from advisor suggestions. Do not infer due dates or progress.",
      parameters: { type: "object", additionalProperties: false, properties: {
        limit: { type: "integer", minimum: 1, maximum: 100 },
        beforeCreatedAt: { type: "string", format: "date-time" },
        beforeActionItemId: { type: "string", minLength: 1, maxLength: 160 }
      }, required: [] }
    }
  },
  {
    type: "function",
    function: {
      name: "reviews.link_context",
      description: "After the user explicitly asks to continue or group work in an open review, link the current conversation automatically and add only selected saved goal revisions and ProjectionRuns that were actually reviewed. The platform supplies the current conversation; do not guess or provide conversation IDs.",
      parameters: { type: "object", additionalProperties: false, required: ["reviewSessionId", "goalRevisionRefs", "projectionRunIds"], properties: {
        reviewSessionId: { type: "string", minLength: 1, maxLength: 160 },
        goalRevisionRefs: { type: "array", maxItems: 100, items: { type: "object", additionalProperties: false, required: ["goalId", "goalRevisionId"], properties: { goalId: { type: "string" }, goalRevisionId: { type: "string" } } } },
        projectionRunIds: { type: "array", maxItems: 100, uniqueItems: true, items: { type: "string", minLength: 1, maxLength: 160 } }
      } }
    }
  },
  {
    type: "function",
    function: {
      name: "reviews.prepare_summary",
      description: "Prepare a session-only review summary for the user to check. Include only decisions the user stated, and link only facts, observations, assumptions, and projections actually reviewed. `nextStepGoalIds` is optional and aligns by index with `nextSteps`; include only Goal IDs the user explicitly connected to that accepted action, otherwise use an empty list. Do not infer a Goal link, due date, owner, or progress.",
      parameters: { type: "object", additionalProperties: false, required: ["reviewSessionId", "overview", "confirmedDecisions", "nextSteps", "reviewedFactIds", "reviewedObservationIds", "reviewedAssumptionIds"], properties: {
        reviewSessionId: { type: "string", minLength: 1, maxLength: 160 }, overview: { type: "string", minLength: 1, maxLength: 2000 },
        confirmedDecisions: { type: "array", items: { type: "object", additionalProperties: false, required: ["text", "goalIds", "projectionRunId"], properties: {
          text: { type: "string", minLength: 1, maxLength: 2000 }, goalIds: { type: "array", uniqueItems: true, items: { type: "string" } }, projectionRunId: { type: ["string", "null"] }
        } } },
        nextSteps: { type: "array", items: { type: "string", minLength: 1, maxLength: 2000 } },
        nextStepGoalIds: { type: "array", maxItems: 100, items: { type: "array", maxItems: 100, uniqueItems: true, items: { type: "string", minLength: 1, maxLength: 160 } } },
        reviewedFactIds: { type: "array", uniqueItems: true, items: { type: "string" } }, reviewedObservationIds: { type: "array", uniqueItems: true, items: { type: "string" } }, reviewedAssumptionIds: { type: "array", uniqueItems: true, items: { type: "string" } }
      } }
    }
  },
  {
    type: "function",
    function: {
      name: "reviews.confirm_summary",
      description: "Save a review summary only after the user explicitly confirms it. This capability is invoked by the confirmation surface, not by the model on its own.",
      parameters: { type: "object", additionalProperties: false, required: ["reviewSessionId", "draftId"], properties: {
        reviewSessionId: { type: "string", minLength: 1, maxLength: 160 }, draftId: { type: "string", minLength: 1, maxLength: 160 }
      } }
    }
  },
  {
    type: "function",
    function: {
      name: "reviews.cancel",
      description: "Cancel an open review only after the user confirms. This changes the review's status and preserves its history; it does not remove any plan data.",
      parameters: { type: "object", additionalProperties: false, required: ["reviewSessionId"], properties: {
        reviewSessionId: { type: "string", minLength: 1, maxLength: 160 }
      } }
    }
  },
  {
    type: "function",
    function: {
      name: "financial_items.list",
      description: "Read the plan's saved financial items and their current classification revisions. Use when the user asks what assets, liabilities, income or expense items have been recorded. Do not add up values or infer missing items.",
      parameters: { type: "object", additionalProperties: false, properties: { limit: { type: "integer", minimum: 1, maximum: 50 } }, required: [] }
    }
  },
  {
    type: "function",
    function: {
      name: "financial_facts.list",
      description: "Read financial facts the user has provided, their declared validity period compared with the Hong Kong as-of date, and field interpretation. Period status does not assess source freshness. The monthly-budget and financial-item dictionaries label their registered fields; other fieldIds are unregistered and every generic fact is marked calculation not_mapped. Missing values remain missing. Do not infer completeness or calculate authoritative totals from these records.",
      parameters: { type: "object", additionalProperties: false, properties: {
        fieldId: { type: "string", minLength: 1, maxLength: 160 }, limit: { type: "integer", minimum: 1, maximum: 100 }
      }, required: [] }
    }
  },
  {
    type: "function",
    function: {
      name: "financial_facts.set_expense_total_purpose",
      description: "Record whether the previously saved uncategorized monthly expense total is a budget or typical actual spending, only when the user answers the immediately preceding question about that total. The platform preserves its amount and validates the current answer. Never infer or split a total.",
      parameters: { type: "object", additionalProperties: false, required: ["purpose", "sourceExcerpt"], properties: {
        purpose: { type: "string", enum: ["budget", "actual"] },
        sourceExcerpt: { type: "string", minLength: 1, maxLength: 160 }
      } }
    }
  },
  {
    type: "function",
    function: {
      name: "financial_facts.prepare",
      description: "Record one clear user-provided financial fact immediately after platform validation. Copy the exact amount-bearing sourceExcerpt from the user's current message or conversation history; never paraphrase it. First decide whether it is a current-state fact; for supported as-is fields, use temporalBasis=current-state and validFrom=null when the user speaks in present tense, and the platform supplies today's Hong Kong date. Preserve its unit, currency, cadence, effective period, subject and linked financial item when stated; missing optional metadata such as tax basis must not delay saving. For an unregistered amount without explicit currency, preserve the amount in the user's major-unit form with unit=currency_amount and currency=null; do not use minor_currency_unit without a currency. Do not ask the user to classify confidence or confirm the amount again. That does not prevent a useful follow-up after saving: during an ongoing current-state review, clarify material missing details such as unstated currency or the scope of a generic cash total. If the user later supplies a currency, update only the same field with its unchanged saved amount and the stated currency. When answering a specific currency question, pass the exact answer as currencyClarificationExcerpt; the platform binds it to the field named in the immediately preceding question. A scenario-only field cannot be stored as a current fact. For one income or expense item, use fieldId current_flow_amount and link its FinancialItem. Unregistered facts remain unmapped to calculations and Projections. Never invent a value or turn an unstated value into zero.",
      parameters: {
        ...financialFactInputSchema(),
        properties: { ...financialFactInputSchema().properties,
          currencyClarificationExcerpt: { type: "string", minLength: 1, maxLength: 120,
            description: "Exact current user reply to the immediately preceding currency question. Use it only for the fact that question named; the platform binds a specific clarification to that one as-is field and rejects unrelated updates. Never infer currency from context." }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "financial_facts.prepare_batch",
      description: "Record a small related group of user-provided financial facts immediately after platform validation. Copy an exact amount-bearing sourceExcerpt for every fact from the user's current message or history; do not paraphrase it. During an agreed comprehensive/current-state review, use this to preserve clear amounts the user already gave; do not make them repeat those amounts. Keep each person's amount separate. For as-is intake, stable unregistered IDs may be as_is_monthly_income_self, as_is_monthly_income_partner, as_is_cash_on_hand, as_is_monthly_expenses_total, and as_is_annual_travel_budget. For present-tense current facts use temporalBasis=current-state and validFrom=null; the platform supplies today's Hong Kong date for these fields. Preserve the amount as stated, use null for unstated currency and cadence, and retain approximate wording in the source without asking the user to label confidence. When currency is not explicit, use unit=currency_amount to preserve the user's major-unit amount with currency=null; do not use minor_currency_unit without a currency. For an annual travel budget, use as_is_annual_travel_budget with cadence=yearly, keep it separate from actual expenses, and never convert it into a monthly amount. Do not infer tax basis, owner, account, currency, total, or a financial category; missing tax basis does not block saving. A monthly expense total without category amounts stays uncategorized; never allocate or calculate a split. A cash figure without an explicit item or currency is a generic current-state fact, not a named account balance or total assets. Unregistered facts are not mapped to calculations or Projections. The platform validates every entry; an invalid or duplicate scope rejects the whole group. Do not ask for a second review or confirmation. If the user broadly says all listed amounts share one currency in direct answer to a broad currency question, pass that exact answer as currencyClarificationExcerpt to update matching facts. For a specific currency answer about one field, use financial_facts.prepare for that field only; the platform can bind the answer to the immediately preceding specific question. Do not re-save unrelated facts or ask for amounts again.",
      parameters: {
        type: "object", additionalProperties: false, required: ["facts"],
        properties: { facts: { type: "array", minItems: 1, maxItems: 10, items: financialFactInputSchema() },
          currencyClarificationExcerpt: { type: "string", minLength: 1, maxLength: 120,
            description: "Exact current user reply to an immediately preceding broad currency question, only when it explicitly applies to all listed amounts." }
        }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "financial_items.prepare_batch",
      description: "Record a small group of related financial item identities the user has already provided. Use only for item type and classification, never for balances or amounts; those have separate records. Do not invent items or turn an inventory into a full-profile checklist. The platform validates every item and any secured-asset references; one invalid entry rejects the whole group. A successful call records the whole group directly.",
      parameters: {
        type: "object", additionalProperties: false, required: ["items"],
        properties: { items: { type: "array", minItems: 1, maxItems: 10, items: financialItemInputSchema() } }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "financial_items.prepare",
      description: "Record an asset, liability, income or expense item the user has clearly provided. This records its identity and classification only, not a balance or financial amount. Use a category allowed for the selected kind (" + FINANCIAL_ITEM_CATEGORY_GUIDANCE + "). If the category is unclear, retain unclassified or ask one focused question; never infer account numbers or ask the user to confirm the same item twice.",
      parameters: financialItemInputSchema()
    }
  },
  {
    type: "function",
    function: {
      name: "financial_items.confirm",
      description: "Save a financial item only after the user explicitly confirms its displayed label, type and classification.",
      parameters: { type: "object", additionalProperties: false, required: ["draftId", "confirmationToken"], properties: {
        draftId: { type: "string", minLength: 1, maxLength: 160 }, confirmationToken: { type: "string", minLength: 1, maxLength: 160 }
      } }
    }
  },
  {
    type: "function",
    function: {
      name: "financial_items.confirm_batch",
      description: "Platform-only confirmation route. Save the displayed group of financial item identities only after the user explicitly confirms the entire group; the model cannot execute this action.",
      parameters: { type: "object", additionalProperties: false, required: ["draftId", "confirmationToken"], properties: {
        draftId: { type: "string", minLength: 1, maxLength: 160 }, confirmationToken: { type: "string", minLength: 1, maxLength: 160 }
      } }
    }
  },
  {
    type: "function",
    function: {
      name: "financial_items.revise",
      description: "Record a clear user-requested correction to a saved financial item's classification or status after platform validation. Use a category allowed for its selected kind (" + FINANCIAL_ITEM_CATEGORY_GUIDANCE + "). This appends a new revision immediately; the old revision remains available to historical projections. Do not ask the user to confirm the same correction again.",
      parameters: { type: "object", additionalProperties: false, required: ["financialItemId", "expectedFinancialItemRevisionId", "revision"], properties: {
        financialItemId: { type: "string", minLength: 1, maxLength: 160 }, expectedFinancialItemRevisionId: { type: "string", minLength: 1, maxLength: 160 },
        revision: { type: "object", additionalProperties: false, required: ["kind", "category", "label", "currency", "liquidityClass", "investabilityClass", "encumbranceStatus", "securedByFinancialItemId", "status"], properties: {
          kind: { type: "string", enum: FINANCIAL_ITEM_KIND_IDS }, category: { type: "string", enum: FINANCIAL_ITEM_CATEGORY_IDS },
          label: { type: "string", minLength: 1, maxLength: 80 }, currency: { type: ["string", "null"], pattern: "^[A-Z]{3}$" },
          liquidityClass: { type: "string", enum: ["immediate", "short_term", "illiquid", "restricted", "unknown", "not_applicable"] },
          investabilityClass: { type: "string", enum: ["investable", "not_investable", "unknown", "not_applicable"] },
          encumbranceStatus: { type: "string", enum: ["unencumbered", "encumbered", "unknown", "not_applicable"] },
          securedByFinancialItemId: { type: ["string", "null"] }, status: { type: "string", enum: ["active", "closed"] }
        } }
      } }
    }
  },
  {
    type: "function",
    function: {
      name: "balance_observations.list",
      description: "Read dated balances and correction history for recorded asset or liability items. An observation is a point-in-time value, not a return or a complete balance sheet.",
      parameters: { type: "object", additionalProperties: false, properties: { financialItemId: { type: "string", minLength: 1, maxLength: 160 }, limit: { type: "integer", minimum: 1, maximum: 50 } }, required: [] }
    }
  },
  {
    type: "function",
    function: {
      name: "balance_observations.prepare_batch",
      description: "Record a small group of balances the user has provided for distinct saved assets or liabilities. Use the saved FinancialItem IDs returned by financial_items.prepare_batch. Each entry needs its own item, amount and currency. For an explicitly current balance (for example the user says 目前／現在), set asOfDate=null and the platform stamps today's Hong Kong date; for a historical balance, use only the date the user stated. Do not ask for a date for a clearly current balance. The platform supplies internal precision and certainty defaults. This batch creates new reported observations only; use the single-observation tool for corrections or unchanged balances. Keep monthly repayment budgets in cashflow, not as balance observations. Do not invent missing entries, combine currencies or calculate totals. A successful call records the group directly.",
      parameters: {
        type: "object", additionalProperties: false, required: ["observations"],
        properties: { observations: { type: "array", minItems: 1, maxItems: 10, items: balanceObservationBatchInputSchema() } }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "balance_observations.prepare",
      description: "Record one dated amount for a specific saved asset or liability. Do not ask the user to classify certainty or precision, and do not total it with other records. Corrections and unchanged values must link to the latest observation for that same item.",
      parameters: { type: "object", additionalProperties: false, required: ["financialItemId", "amountMinor", "currency", "asOfDate", "ownerId", "payerId", "observationKind", "supersedesObservationId"], properties: {
        financialItemId: { type: "string", minLength: 1, maxLength: 160 }, amountMinor: { type: "string", pattern: "^(0|[1-9][0-9]*)$" }, currency: { type: "string", pattern: "^[A-Z]{3}$" },
        asOfDate: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
        ownerId: { type: ["string", "null"] }, payerId: { type: ["string", "null"] },
        observationKind: { type: "string", enum: ["reported", "unchanged", "correction"] }, supersedesObservationId: { type: ["string", "null"] }
      } }
    }
  },
  {
    type: "function",
    function: {
      name: "balance_observations.confirm_batch",
      description: "Platform-only confirmation route. Save the displayed group of new reported balance observations only after the user explicitly confirms all entries; the model cannot execute this action.",
      parameters: { type: "object", additionalProperties: false, required: ["draftId", "confirmationToken"], properties: {
        draftId: { type: "string", minLength: 1, maxLength: 160 }, confirmationToken: { type: "string", minLength: 1, maxLength: 160 }
      } }
    }
  },
  {
    type: "function",
    function: {
      name: "balance_observations.confirm",
      description: "Save the displayed dated balance only after the user explicitly confirms it.",
      parameters: { type: "object", additionalProperties: false, required: ["draftId", "confirmationToken"], properties: {
        draftId: { type: "string", minLength: 1, maxLength: 160 }, confirmationToken: { type: "string", minLength: 1, maxLength: 160 }
      } }
    }
  },
  {
    type: "function",
    function: {
      name: "projection.list",
      description: "Read saved ProjectionRuns with their pinned plan and goal revisions, source records, assumptions, coverage and calculation-policy status. If a relevant older run is not on the first page, follow nextCursor with both cursor fields. Do not describe an insufficient or unapproved run as a financial forecast.",
      parameters: { type: "object", additionalProperties: false, properties: {
        limit: { type: "integer", minimum: 1, maximum: 20 },
        beforeGeneratedAt: { type: "string", format: "date-time" },
        beforeProjectionRunId: { type: "string", minLength: 1, maxLength: 160 }
      }, required: [] }
    }
  },
  {
    type: "function",
    function: {
      name: "projection.prepare",
      description: "Prepare a version-pinned baseline, one-goal, or multi-goal projection request for user review. Include only saved goal revision IDs and explicit user assumptions; scenarioId must be null because monthly cashflow scenarios are not mapped to capital projections. Current capital calculation policy is pending independent finance review, so this saves an insufficient evidence record and produces no authoritative capital values.",
      parameters: { type: "object", additionalProperties: false, required: ["variant", "startMonth", "endMonth", "goalRevisionRefs", "scenarioId", "assumptions"], properties: {
        variant: { type: "string", enum: ["baseline", "goal", "portfolio"] },
        startMonth: { type: "string", pattern: "^\\d{4}-(0[1-9]|1[0-2])$" },
        endMonth: { type: "string", pattern: "^\\d{4}-(0[1-9]|1[0-2])$" },
        goalRevisionRefs: { type: "array", items: { type: "object", additionalProperties: false, required: ["goalId", "goalRevisionId"], properties: {
          goalId: { type: "string", minLength: 1, maxLength: 160 }, goalRevisionId: { type: "string", minLength: 1, maxLength: 160 }
        } } },
        scenarioId: { type: "null" },
        assumptions: { type: "array", items: { type: "object", additionalProperties: false, required: ["fieldId", "value", "unit", "currency", "certainty"], properties: {
          fieldId: { type: "string", minLength: 1, maxLength: 160 }, value: { type: ["string", "boolean"] }, unit: { type: "string", minLength: 1, maxLength: 160 },
          currency: { type: ["string", "null"], pattern: "^[A-Z]{3}$" }, certainty: { type: "string", enum: ["estimate", "assumption"] }
        } } }
      } }
    }
  },
  {
    type: "function",
    function: {
      name: "projection.confirm",
      description: "Save a version-pinned ProjectionRun only after the user confirms its visible inputs and assumptions. If saved, results remain explicitly insufficient until the independent finance policy gate is approved.",
      parameters: { type: "object", additionalProperties: false, required: ["draftId", "confirmationToken"], properties: {
        draftId: { type: "string", minLength: 1, maxLength: 160 }, confirmationToken: { type: "string", minLength: 1, maxLength: 160 }
      } }
    }
  },
  {
    type: "function",
    function: {
      name: "plan.get_summary",
      description: "Read a compact summary of the current local plan, revision and recorded-data counts only when the user asks for an overall plan summary or version. Do not use to answer what financial data is missing; the coverage tool already answers that. Do not expose raw storage records.",
      parameters: { type: "object", additionalProperties: false, properties: {}, required: [] }
    }
  },
  {
    type: "function",
    function: {
      name: "plan.get_assets_liabilities",
      description: "Read saved FinancialItems (asset, liability, income and expense identities), their current classifications, dated BalanceObservations, generic Facts with field interpretation and declared-period status, and legacy P05 cash observations. Use when the user asks which items or dated balances are recorded. State that the list may be incomplete and no approved household totals are available. Declared-period status does not assess source freshness; generic Facts are marked calculation not_mapped. Do not total observations, convert currencies, present one account as total household assets, or treat monthly commitments as debt principal.",
      parameters: { type: "object", additionalProperties: false, properties: {}, required: [] }
    }
  },
  {
    type: "function",
    function: {
      name: "plan.get_revision",
      description: "Read the active revision or one identified local revision, including saved field values, their sources, and the receipt summary. Use when the user asks what data was recorded. Do not use for a one-time Canvas analysis or temporary draft.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: { revisionId: { type: "string", maxLength: 120 } },
        required: []
      }
    }
  },
  {
    type: "function",
    function: {
      name: "evidence.trace_item",
      description: "Find one local fact, evidence item, Plan or Goal revision, confirmed Goal, ReviewSession, ActionItem, ProjectionRun, receipt, scenario or observation by its opaque ID and return a bounded record. ReviewSession results include structured links and confirmed summaries, never full conversation transcripts.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: { itemId: { type: "string", minLength: 1, maxLength: 120 } },
        required: ["itemId"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "evidence.list_assumptions",
      description: "List the approved calculation scope and explicit limitations for currently supported local finance metrics.",
      parameters: { type: "object", additionalProperties: false, properties: {}, required: [] }
    }
  },
  {
    type: "function",
    function: {
      name: "intake.get_form_schema",
      description: "Read the fixed local schema for an approved intake form. Never create fields or change constraints in the model.",
      parameters: {
        type: "object",
        additionalProperties: false,
        properties: { formId: { type: "string", enum: ["family-budget-v2"] } },
        required: ["formId"]
      }
    }
  },
  {
    type: "function",
    function: {
      name: "finance.project_scenario",
      description: "Compare one proposed change with a saved plan only when the current saved plan already contains a complete baseline, including a saved target rent. If the new rent exists only in chat or an open form, this tool cannot use it as the baseline; use the Canvas form for a one-time analysis, or prepare a plan change for review if the user wants it saved. Include an exact sourceExcerpt for each proposed change. Missing baseline data returns an insufficient result; this never saves the scenario.",
      parameters: {
        type: "object", additionalProperties: false, required: ["changes"],
        properties: { changes: { type: "array", minItems: 1, maxItems: 2, items: { $ref: "#/$defs/scenarioChange" } } },
        $defs: { scenarioChange: { type: "object", additionalProperties: false, required: ["fieldId", "amount", "sourceExcerpt"], properties: { fieldId: { type: "string", enum: ["target_rent", "care_education"] }, amount: { type: "string", minLength: 1, maxLength: 30, description: "Plain HKD amount only, for example 27000 or 27000.50. Do not include HKD, currency symbols, or thousands commas." }, effectiveMonth: { type: ["string", "null"], pattern: "^\\d{4}-(0[1-9]|1[0-2])$" }, sourceExcerpt: { type: "string", minLength: 1, maxLength: 120 } } } }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "finance.compare_scenarios",
      description: "Compare up to three proposed changes against the same saved plan only when its complete baseline, including target rent, is already saved. If a new rent exists only in chat or an open form, use the Canvas form for a one-time analysis, or prepare a plan change for review if the user wants it saved. Each change needs an exact sourceExcerpt from the user's messages. No scenario is saved.",
      parameters: {
        type: "object", additionalProperties: false, required: ["scenarios"],
        properties: { scenarios: { type: "array", minItems: 1, maxItems: 3, items: { type: "object", additionalProperties: false, required: ["label", "changes"], properties: { label: { type: "string", minLength: 1, maxLength: 80 }, changes: { type: "array", minItems: 1, maxItems: 2, items: { $ref: "#/$defs/scenarioChange" } } } } } },
        $defs: { scenarioChange: { type: "object", additionalProperties: false, required: ["fieldId", "amount", "sourceExcerpt"], properties: { fieldId: { type: "string", enum: ["target_rent", "care_education"] }, amount: { type: "string", minLength: 1, maxLength: 30, description: "Plain HKD amount only, for example 27000 or 27000.50. Do not include HKD, currency symbols, or thousands commas." }, effectiveMonth: { type: ["string", "null"], pattern: "^\\d{4}-(0[1-9]|1[0-2])$" }, sourceExcerpt: { type: "string", minLength: 1, maxLength: 120 } } } }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "plan.prepare_revision",
      description: "Legacy compatibility tool. Do not call this to save or change user-provided values; an explicit Canvas form submission records its filled values directly, and clear conversational facts use financial_facts.prepare or financial_facts.prepare_batch. Do not ask the user to review or confirm the same values again. For a one-time what-if analysis, use the Canvas analysis action.",
      parameters: budgetSubmissionParameters()
    }
  },
  {
    type: "function",
    function: {
      name: "plan.publish_revision",
      description: "Publish a prepared budget revision only after the user confirms its candidate in the local review flow.",
      parameters: { type: "object", additionalProperties: false, required: ["candidateId", "confirmationToken"], properties: { candidateId: { type: "string", maxLength: 120 }, confirmationToken: { type: "string", maxLength: 120 } } }
    }
  },
  {
    type: "function",
    function: {
      name: "comparison.review",
      description: "Review one saved scenario or list saved scenarios, including their original deterministic comparison evidence.",
      parameters: { type: "object", additionalProperties: false, properties: { scenarioId: { type: "string", maxLength: 120 } }, required: [] }
    }
  },
  {
    type: "function",
    function: {
      name: "comparison.adopt",
      description: "Adopt a saved scenario as a new plan revision. The platform requires a separate explicit user confirmation.",
      parameters: { type: "object", additionalProperties: false, required: ["scenarioId"], properties: { scenarioId: { type: "string", maxLength: 120 } } }
    }
  },
  {
    type: "function",
    function: {
      name: "actuals.prepare_observation",
      description: "Legacy compatibility tool; do not use for a clear new record or correction. Use actuals.record_observation, which records the user's stated amount directly after platform validation without asking them to classify confidence or confirm it again.",
      parameters: { type: "object", additionalProperties: false, required: ["scopeId", "asOfDate", "amount", "certainty", "sourceExcerpt"], properties: { scopeId: { type: "string", enum: ["single_cash_account", "cash_on_hand"] }, accountLabel: { type: "string", maxLength: 80 }, asOfDate: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" }, amount: { type: "string", minLength: 1, maxLength: 30 }, certainty: { type: "string", enum: ["confirmed", "estimate", "unknown"] }, sourceExcerpt: { type: "string", minLength: 1, maxLength: 500 } } }
    }
  },
  {
    type: "function",
    function: {
      name: "actuals.correct_observation",
      description: "Legacy compatibility tool; do not use. To record or correct an observation in response to a clear user request, use actuals.record_observation, which saves directly after platform validation without asking for a second confirmation.",
      parameters: { type: "object", additionalProperties: false, required: ["observationId", "scopeId", "asOfDate", "amount", "certainty", "sourceExcerpt"], properties: { observationId: { type: "string", maxLength: 120 }, scopeId: { type: "string", enum: ["single_cash_account", "cash_on_hand"] }, accountLabel: { type: "string", maxLength: 80 }, asOfDate: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" }, amount: { type: "string", minLength: 1, maxLength: 30 }, certainty: { type: "string", enum: ["confirmed", "estimate", "unknown"] }, sourceExcerpt: { type: "string", minLength: 1, maxLength: 500 } } }
    }
  },
  {
    type: "function",
    function: {
      name: "actuals.record_observation",
      description: "When the user wants to record or correct their own dated cash balance, record it directly after platform validation. Provide the amount, date, scope, and account label when relevant; sourceExcerpt must be an exact quote from the user's message and include the amount and date. Do not ask the user to label the amount as confirmed or an estimate. Never call this tool when the current message says not to save or to use the information only this time. For a correction or unchanged observation, include the observation ID already returned by the platform. This does not change the monthly plan or financial calculations.",
      parameters: {
        type: "object",
        additionalProperties: false,
        required: ["scopeId", "asOfDate", "amount", "sourceExcerpt"],
        properties: {
          scopeId: { type: "string", enum: ["single_cash_account", "cash_on_hand"] },
          accountLabel: { type: "string", maxLength: 80 },
          asOfDate: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
          amount: { type: "string", minLength: 1, maxLength: 30 },
          sourceExcerpt: { type: "string", minLength: 1, maxLength: 500 }
        }
      }
    }
  },
  ...FINANCIAL_TOOLKIT_PACKAGES.map((toolkit) => ({
      type: "function",
      function: {
        name: toolkit.capabilityId,
        description: `${toolkit.summary} A complete result requires: ${toolkit.required.length ? toolkit.required.map((id) => toolkit.fields.find((field) => field.id === id)?.label ?? id).join("、") : "at least one explicitly sourced quote value"}. Use only when the user asks for this analysis. For every supplied amount, rate, period, or category, pass its exact short user quote in sourceExcerpts; the quote must be present in the conversation and contain the matching value. Leave unknown values out or null. Never infer missing amounts or assumptions. Results are deterministic scenarios, not advice or recommendations. Do not save them as plan facts; the existing local conversation-transcript policy still applies.`,
        parameters: {
          type: "object",
          additionalProperties: false,
          required: ["values", "sourceExcerpts"],
          properties: {
            values: {
              type: "object",
              additionalProperties: false,
              properties: Object.fromEntries(toolkit.fields.map((field) => [field.id, {
                type: ["string", "null"],
                maxLength: 30,
                ...(field.unit === "enum"
                  ? { enum: [...field.options, null] }
                  : { pattern: field.unit === "months"
                    ? "^\\d{1,4}$"
                    : field.unit === "percent"
                      ? "^-?\\d{1,4}(?:\\.\\d{1,2})?$"
                      : field.signed ? "^-?\\d+(?:\\.\\d{1,2})?$" : "^\\d+(?:\\.\\d{1,2})?$" }),
                description: field.unit === "enum"
                  ? `只有來源原句明確說明時才選擇：${field.options.join(" / ")}。`
                  : field.unit === "money" || field.unit === "signed-money"
                    ? field.signed ? "港幣元數字，不含貨幣符號；負數代表提款／減少；平台轉成仙。" : "港幣元數字，不含貨幣符號；平台轉成仙。"
                    : field.unit === "percent"
                      ? /(?:MortgageRate|AnnualRate)$/u.test(field.id)
                        ? "百分比原值，例如 3.5 表示 3.5%；來源原句需明確說明全期固定／不變。"
                        : /(?:InterestRate)$/u.test(field.id)
                          ? "報價中列明的百分比原值；只記錄原文，不推算逆按揭結餘。"
                          : /(?:baselineAnnualReturn)$/u.test(field.id)
                            ? "百分比原值；來源需明確標示基準回報假設或一般情境。"
                            : /(?:stressAnnualReturn)$/u.test(field.id)
                              ? "百分比原值；來源需明確標示壓力或下行情境回報。"
                              : /(?:AnnualReturn|InflationRate)$/u.test(field.id)
                                ? "百分比原值，例如 3.5 表示 3.5%；來源原句需明確標示為假設或情境。"
                                : /ShockRate$/u.test(field.id)
                                  ? "百分比原值，例如 -5 表示 -5%；來源原句需明確指出收入／支出變動方向。"
                                  : "百分比原值，例如 3.5 表示 3.5%。"
                    : "月數；原句如用年，按 1 年 = 12 個月換算。"
              }]))
            },
            sourceExcerpts: {
              type: "object",
              additionalProperties: false,
              properties: Object.fromEntries(toolkit.fields.map((field) => [field.id, {
                type: "string",
                minLength: 1,
                maxLength: 500,
                description: "用戶原話中包含此欄位及唯一對應金額、百分比、期間或類別的精確連續摘錄。"
              }]))
            }
          }
        }
      }
  })),
  {
    type: "function",
    function: {
      name: "canvas.show_note",
      description: "Show one session-only note when the user wants to read or continue it. First use the note list if its ID is not known.",
      parameters: { type: "object", additionalProperties: false, required: ["noteId"], properties: { noteId: { type: "string", maxLength: 120 } } }
    }
  },
  {
    type: "function",
    function: {
      name: "canvas.show_receipt",
      description: "Show a short local save receipt when the user wants to check a saved change. Use a known receipt ID from the current plan; raw storage records are not available.",
      parameters: { type: "object", additionalProperties: false, required: ["receiptId"], properties: { receiptId: { type: "string", maxLength: 120 } } }
    }
  }
];
