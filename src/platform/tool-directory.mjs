import { FINANCIAL_TOOLKIT_PACKAGES } from "../domain/financial-toolkit-analysis.mjs";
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
    certainty: { type: "string", enum: ["confirmed", "estimate"] },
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
  certainty: { type: "string", enum: ["confirmed", "estimate", "assumption", "unknown"] },
  temporalBasis: { type: "string", minLength: 1, maxLength: 160 },
  validFrom: { type: ["string", "null"], pattern: "^\\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\\d|3[01]))?$" },
  validTo: { type: ["string", "null"], pattern: "^\\d{4}-(?:0[1-9]|1[0-2])(?:-(?:0[1-9]|[12]\\d|3[01]))?$" },
  ownerId: { type: ["string", "null"], maxLength: 160 },
  payerId: { type: ["string", "null"], maxLength: 160 }
});
const FINANCIAL_FACT_REQUIRED = Object.freeze(Object.keys(FINANCIAL_FACT_PROPERTIES));

function financialFactInputSchema() {
  return {
    type: "object", additionalProperties: false, required: [...FINANCIAL_FACT_REQUIRED],
    properties: structuredClone(FINANCIAL_FACT_PROPERTIES)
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
    required: ["financialItemId", "amountMinor", "currency", "asOfDate", "precision", "certainty", "ownerId", "payerId"],
    properties: {
      financialItemId: { type: "string", minLength: 1, maxLength: 160 },
      amountMinor: { type: "string", pattern: "^(0|[1-9][0-9]*)$" },
      currency: { type: "string", pattern: "^[A-Z]{3}$" },
      asOfDate: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
      precision: { type: "string", enum: ["exact", "rounded", "approximate"] },
      certainty: { type: "string", enum: ["confirmed", "estimate", "assumption"] },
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
      description: "Show the approved household monthly budget form when the user clearly asks to enter or edit monthly income, rent, regular expenses, or childcare and education costs, or when the user has a specific analysis goal and chooses to fill several missing values together. If they ask what information is needed, explain the relevant inputs in chat first; do not open a form just to list them. If no supported amount is available and the user only asks whether an unknown field can stay blank or says they will provide values later, answer in chat instead of opening an empty form. Open an empty form only when the user clearly asks to start entering data now. This form is for recurring monthly cashflow, not a dated cash-balance observation. If the user only describes a worry or has not said what decision they want, ask one short question in chat. For a simple saved-data question, answer with the coverage query first. Prefill only exact supported values from the user's current or earlier messages; each sourceExcerpt must be an exact, continuous quote. Keep enough nearby wording to identify the field and copy any words between the field and amount. For example, for a quoted new-home asking rent, include the exact phrase \"月租開價\"; do not replace it with your own wording. The form remains an unsaved draft.",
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
      description: "Show the approved cash-balance form only when the user wants to enter or update a specific cash balance for a specific date. This is not for monthly cashflow, rent affordability, or recurring budget expenses; use the household monthly budget form for those. It replaces the current Canvas form, so do not open it after another input form was shown in the same turn. Do not guess a missing date, account label, amount, or certainty.",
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
      description: "Open the categorized monthly budget or actuals form when the user clearly wants to build or update their household budget, record a completed month's realized income and spending, or continue an agreed financial review. Budgets are planned amounts effective from the selected month; actuals are totals for the full calendar month, never month-to-date totals. They remain separate and are compared category by category. Income IDs are salary, business, rental, investment, benefit, other, unclassified. Expense IDs are housing, daily_essentials, transport, household, childcare, education, travel, insurance, tax, debt_repayment, healthcare, subscriptions, other, unclassified. Explain briefly why a broad financial picture helps ongoing financial planning, but let the user start with relevant categories, leave others untouched, or mark a value unknown. Never imply every category is required. Do not use this for balances on a particular date. Amounts use the active Plan currency. If the user's exact conversation wording clearly names one category and one amount (or explicitly says it is unknown), prefill that field with a short exact sourceExcerpt; do not infer a category or certainty, and do not prefill hypothetical values as current actuals. The form is an unsaved draft and requires review and explicit confirmation before saving. Default a budget to the current Hong Kong month; default actuals to the last completed month. If the user asks for a current-month-to-date total, explain that it cannot be compared with a full-month budget and ask whether to wait until month-end; do not pass that amount as a full-month actual.",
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
              required: ["flowType", "categoryId", "amount", "certainty", "sourceExcerpt"],
              properties: {
                flowType: { type: "string", enum: ["income", "expense"] },
                categoryId: { type: "string", enum: ["salary", "business", "rental", "investment", "benefit", "housing", "daily_essentials", "transport", "household", "childcare", "education", "travel", "insurance", "tax", "debt_repayment", "healthcare", "subscriptions", "other", "unclassified"] },
                amount: { type: ["string", "null"], maxLength: 30 },
                certainty: { type: "string", enum: ["confirmed", "estimate", "unknown"] },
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
      description: "Use only when the user explicitly corrects a value already shown in an open Canvas budget form, or clearly marks that form field as unknown. Do not use this to save newly shared facts, to restate that a value is an estimate, or when no form value needs changing. For a provided value, include status=provided, the full HKD amount as a plain string such as \"27000\", and certainty. For unknown, use status=unknown and set amount and certainty to null. Quote the exact user words in sourceExcerpt, including enough nearby wording to identify the field and amount or unknown status. Never save the plan.",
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
              required: ["fieldId", "status", "amount", "certainty", "sourceExcerpt"],
              properties: {
                fieldId: { type: "string", enum: ["monthly_income", "current_rent", "target_rent", "monthly_commitments", "care_education"] },
                status: { type: "string", enum: ["provided", "unknown"] },
                amount: { type: ["string", "null"], maxLength: 30, description: "Plain HKD amount in dollars, for example 27000. Use null only when status is unknown." },
                certainty: { type: ["string", "null"], enum: ["confirmed", "estimate", null], description: "Use confirmed or estimate for a provided value; use null when status is unknown." },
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
      name: "intake.save_conversation_facts",
      description: "Save clear HKD monthly facts from this conversation to the current plan only when the user's intent is to keep them as part of the ongoing household plan or they ask you to record them. A clear number alone is not a reason to save it. Never call this tool when the current message says not to save or only use the information for this time. When the user gives figures for a one-time affordability question, quote review, comparison, or temporary analysis, keep them in chat or an unsaved Canvas draft unless they also want the plan updated; keep estimates and proposed costs temporary when their lasting use is unclear. For each sourceExcerpt, copy one exact, continuous piece of the user's message: do not rewrite it or skip words between the field name, HKD currency marker, and amount. Each excerpt must contain exactly one amount; keep neighboring clauses with other amounts out. For income, the source must clearly say it is household or combined income and is after tax or take-home pay; if it only states one person's salary, ask whether it is personal or household income and do not call this tool. Pass each amount in HKD dollars as a plain string such as \"87000\"; do not convert it to cents. Include clear facts in one call, up to five fields. A proposed new monthly rent may be saved only when the user explicitly asks in the current message to add that estimate to the plan; include intentExcerpt as an exact quote from that current request. Do not save a proposed rent merely because the user mentioned it for a one-time what-if or comparison; for that, keep it in a Canvas draft or temporary scenario. For other fields intentExcerpt may be omitted. Do not save third-party, unclear, or dated facts, and never overwrite a different saved value.",
      parameters: {
        type: "object",
        additionalProperties: false,
        required: ["updates"],
        properties: {
          updates: {
            type: "array",
            minItems: 1,
            maxItems: 5,
            items: {
              type: "object",
              additionalProperties: false,
              required: ["fieldId", "amount", "certainty", "sourceExcerpt"],
              properties: {
                fieldId: { type: "string", enum: ["monthly_income", "current_rent", "target_rent", "monthly_commitments", "care_education"] },
                amount: { type: "string", minLength: 1, maxLength: 30, description: "Plain HKD amount in dollars, for example 87000. The platform converts it to cents." },
                certainty: { type: "string", enum: ["confirmed", "estimate"] },
                sourceExcerpt: { type: "string", maxLength: 100, description: "One exact continuous excerpt with the field, an HKD currency marker, and exactly one amount. Do not include adjacent clauses that contain other amounts." },
                intentExcerpt: { type: "string", maxLength: 200, description: "For target_rent only: an exact excerpt from the current user message that explicitly asks to save the proposed rent to this plan. Omit for other fields." }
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
      name: "planning.get_coverage",
      description: "Use when the user asks what monthly budget fields or financial profile records exist, what is missing, or whether data is ready for an analysis. This returns the versioned five-field monthly-budget dictionary, required-input coverage for that narrow budget candidate only, and an inventory of saved generic facts/items/observations. The registeredFinancialFactFieldInventory shows each registered field's saved generic FinancialFact state (recorded, explicitly_unknown, mixed, not_recorded, or scenario_only) without exposing amounts; it describes only planning.financialFacts, while monthly budget candidate values are reported separately. Neither dictionary is a holistic checklist; inventory state alone must not trigger data collection. The item inventory groups active items by kind/category and shows whether each has a compatible linked BalanceObservation or current-flow Fact; this is record presence, not a missing-data checklist. Budget-candidate requirements are not a holistic financial-profile checklist. Declared validity periods are compared with the Hong Kong as-of date; source freshness remains not_assessed without a field-specific policy. Candidate input coverage is not finance approval or recommendation readiness. Facts outside all registered financial dictionaries are marked unregistered. Holistic profile completeness is not_assessed, and its separate inputRequirementCoverage only uses registered selectors in an approved holistic_review policy. Holistic and per-goal FinancialFact, FinancialItem and BalanceObservation coverage use a unique, effective, approved policy bound to the relevant field dictionary and applicable jurisdiction; this build has no approved policy instances. A latest BalanceObservation does not establish freshness. Even when required inputs are covered, calculation readiness is separate. Do not infer readiness from record counts. Use plan.get_assets_liabilities to inspect saved item labels, classifications and balance observations. Use plan.get_revision for exact saved budget values or certainty. Do not use for a one-time Canvas analysis or temporary scenario already discussed. Do not infer household completeness, financial health or totals; show not-recorded separately from zero.",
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
      description: "Read current user-confirmed general financial facts, including certainty, declared validity period compared with the Hong Kong as-of date, and field interpretation. Period status does not assess source freshness. The monthly-budget and financial-item dictionaries label their registered fields; other fieldIds are unregistered and every generic fact is marked calculation not_mapped. Unknown values remain unknown. Do not infer completeness or calculate authoritative totals from these records.",
      parameters: { type: "object", additionalProperties: false, properties: {
        fieldId: { type: "string", minLength: 1, maxLength: 160 }, limit: { type: "integer", minimum: 1, maximum: 100 }
      }, required: [] }
    }
  },
  {
    type: "function",
    function: {
      name: "financial_facts.prepare",
      description: "Prepare one user-provided financial fact for review. Preserve whether it is confirmed, estimated, an assumption or explicitly unknown, and preserve its unit, currency, cadence, effective period, subject and linked financial item. For a registered field, match its definition exactly; a scenario-only field cannot be stored as a current fact. For one income or expense item, use fieldId current_flow_amount, link its financialItemId, and preserve the user-provided currency and cadence; this field does not apply to asset or liability balances. The candidate response includes any known dictionary definition; unregistered fieldIds stay unregistered, and generic Facts are not mapped to calculations or Projections. The candidate is session-only until the user reviews and confirms it; never invent a value or turn an unknown into zero.",
      parameters: financialFactInputSchema()
    }
  },
  {
    type: "function",
    function: {
      name: "financial_facts.prepare_batch",
      description: "Prepare a small group of user-provided financial facts for one review and one confirmation. Use only for related values the user has already provided or explicitly wants to enter together; do not fill missing values or create a household profile checklist. Each entry keeps its own field, value, certainty, unit, currency, cadence, period and participant scope. The platform validates every entry; one invalid or duplicate scope rejects the whole group. Unregistered facts remain unregistered and none are mapped to calculations or Projections. The group stays session-only until the user reviews and confirms it.",
      parameters: {
        type: "object", additionalProperties: false, required: ["facts"],
        properties: { facts: { type: "array", minItems: 1, maxItems: 10, items: financialFactInputSchema() } }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "financial_items.prepare_batch",
      description: "Prepare a small group of related financial item identities the user has already provided, for one review and one confirmation. Use only for item type and classification, never for balances or amounts; those have separate records. Do not invent items or turn an inventory into a full-profile checklist. The platform validates every item and any secured-asset references; one invalid entry rejects the whole group. The candidate remains session-only until the user reviews and confirms it.",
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
      description: "Prepare a session-only asset, liability, income or expense item for the user to review. This records its identity and classification only, not a balance or verified financial fact. Use a category allowed for the selected kind (" + FINANCIAL_ITEM_CATEGORY_GUIDANCE + "). Keep uncertain classifications as unclassified or unknown; never infer account numbers.",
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
      description: "Prepare a revision to a saved financial item's classification or status. Use a category allowed for its selected kind (" + FINANCIAL_ITEM_CATEGORY_GUIDANCE + "). The old revision remains available to historical projections; the new revision is saved only after user confirmation.",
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
      description: "Prepare a small group of dated balances the user has already provided for distinct saved assets or liabilities. Every entry needs its own explicit item, amount, currency, as-of date, precision and certainty. This batch creates new reported observations only; use the single-observation tool for corrections or unchanged balances. Do not estimate missing entries, combine currencies or calculate totals. The group remains session-only until the user reviews and confirms it.",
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
      description: "Prepare one dated amount for a specific saved asset or liability. Present its currency, as-of date, certainty, precision, owner and payer for user review. Do not total it with other records. Corrections and unchanged values must link to the latest observation for that same item.",
      parameters: { type: "object", additionalProperties: false, required: ["financialItemId", "amountMinor", "currency", "asOfDate", "precision", "certainty", "ownerId", "payerId", "observationKind", "supersedesObservationId"], properties: {
        financialItemId: { type: "string", minLength: 1, maxLength: 160 }, amountMinor: { type: "string", pattern: "^(0|[1-9][0-9]*)$" }, currency: { type: "string", pattern: "^[A-Z]{3}$" },
        asOfDate: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" }, precision: { type: "string", enum: ["exact", "rounded", "approximate"] },
        certainty: { type: "string", enum: ["confirmed", "estimate", "assumption"] }, ownerId: { type: ["string", "null"] }, payerId: { type: ["string", "null"] },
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
      description: "Read the active revision or one identified local revision, including the exact saved field values, whether they are confirmed or estimated, their sources, and the receipt summary. Use when the user asks to verify what amount or estimate was saved. Do not use for a one-time Canvas analysis or temporary draft.",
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
        $defs: { scenarioChange: { type: "object", additionalProperties: false, required: ["fieldId", "amount", "certainty", "sourceExcerpt"], properties: { fieldId: { type: "string", enum: ["target_rent", "care_education"] }, amount: { type: "string", minLength: 1, maxLength: 30, description: "Plain HKD amount only, for example 27000 or 27000.50. Do not include HKD, currency symbols, or thousands commas." }, certainty: { type: "string", enum: ["confirmed", "estimate"] }, effectiveMonth: { type: ["string", "null"], pattern: "^\\d{4}-(0[1-9]|1[0-2])$" }, sourceExcerpt: { type: "string", minLength: 1, maxLength: 120 } } } }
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
        $defs: { scenarioChange: { type: "object", additionalProperties: false, required: ["fieldId", "amount", "certainty", "sourceExcerpt"], properties: { fieldId: { type: "string", enum: ["target_rent", "care_education"] }, amount: { type: "string", minLength: 1, maxLength: 30, description: "Plain HKD amount only, for example 27000 or 27000.50. Do not include HKD, currency symbols, or thousands commas." }, certainty: { type: "string", enum: ["confirmed", "estimate"] }, effectiveMonth: { type: ["string", "null"], pattern: "^\\d{4}-(0[1-9]|1[0-2])$" }, sourceExcerpt: { type: "string", minLength: 1, maxLength: 120 } } } }
      }
    }
  },
  {
    type: "function",
    function: {
      name: "plan.prepare_revision",
      description: "Use only when the user wants to change already saved budget values, or when they are asking to save values they entered in an open Canvas form. Validate the entries and prepare one short-lived review candidate; this does not change the active plan and the user must review and confirm it. If a value came from a clear user statement in the conversation and the user asks to record it, use intake.save_conversation_facts for its direct, source-checked save instead of preparing a review candidate. Do not use this for a one-time what-if analysis (use the Canvas analysis action).",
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
      description: "Prepare a dated cash balance only when a correction or a source conflict needs review. A clear new balance should use the direct-save tool. Include the exact current-message excerpt and its stated certainty. If certainty is not clearly stated, use certainty=unknown; never assume confirmed or estimate. This does not save the observation.",
      parameters: { type: "object", additionalProperties: false, required: ["scopeId", "asOfDate", "amount", "certainty", "sourceExcerpt"], properties: { scopeId: { type: "string", enum: ["single_cash_account", "cash_on_hand"] }, accountLabel: { type: "string", maxLength: 80 }, asOfDate: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" }, amount: { type: "string", minLength: 1, maxLength: 30 }, certainty: { type: "string", enum: ["confirmed", "estimate", "unknown"] }, sourceExcerpt: { type: "string", minLength: 1, maxLength: 500 } } }
    }
  },
  {
    type: "function",
    function: {
      name: "actuals.correct_observation",
      description: "Prepare a correction linked to one saved cash observation. Include the exact current-message excerpt. The platform checks the source and keeps the earlier observation; saving the correction requires a separate review. If the user says certainty is unknown, use unknown rather than assuming confirmed or estimate.",
      parameters: { type: "object", additionalProperties: false, required: ["observationId", "scopeId", "asOfDate", "amount", "certainty", "sourceExcerpt"], properties: { observationId: { type: "string", maxLength: 120 }, scopeId: { type: "string", enum: ["single_cash_account", "cash_on_hand"] }, accountLabel: { type: "string", maxLength: 80 }, asOfDate: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" }, amount: { type: "string", minLength: 1, maxLength: 30 }, certainty: { type: "string", enum: ["confirmed", "estimate", "unknown"] }, sourceExcerpt: { type: "string", minLength: 1, maxLength: 500 } } }
    }
  },
  {
    type: "function",
    function: {
      name: "actuals.record_observation",
      description: "When the user asks to keep their own dated cash balance and the amount, date, scope, and short account label are clear in one exact quote from the current message, save one record directly. Quote their words exactly; do not add an explanation or combine in your own wording. Never call this tool when the current message says not to save or only use the information for this time. certainty may be confirmed, estimate, or unknown. Use confirmed only when the user clearly says the amount is confirmed; use estimate only when they clearly describe an estimate. If they say the status was not stated, or neither status is stated, use unknown; do not treat the words confirmed or estimate as a status when they are only mentioned as choices. Never assume confirmed. Ask only if the amount, date, or cash scope is unclear. This does not change the monthly plan or financial calculations. Use the review tool for a correction or an unchanged observation.",
      parameters: {
        type: "object",
        additionalProperties: false,
        required: ["scopeId", "asOfDate", "amount", "certainty", "sourceExcerpt"],
        properties: {
          scopeId: { type: "string", enum: ["single_cash_account", "cash_on_hand"] },
          accountLabel: { type: "string", maxLength: 80 },
          asOfDate: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
          amount: { type: "string", minLength: 1, maxLength: 30 },
          certainty: { type: "string", enum: ["confirmed", "estimate", "unknown"] },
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
