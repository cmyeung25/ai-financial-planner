export const INTAKE_FIELD_ALIASES = Object.freeze({
  monthly_income: /(?:家庭每月實收收入|每月實收收入|實收收入|家庭收入|月薪|每月收入|收入)/u,
  current_rent: /(?:目前(?:每月)?租金|現時(?:每月)?租金|依家(?:每月)?租金|而家(?:每月)?租金|現租)/u,
  target_rent: /(?:預計(?:每月)?新租金|目標(?:每月)?租金|新租金|搬屋租金|新單位租金|月租開價|(?:新屋|新居|新單位)[^。！？；\n]{0,12}?(?:月租|租金)|(?:睇中|考慮租|打算租)[^。！？；\n]{0,16}?(?:月租|租金)|搬(?:到|去|入)[^。！？；\n]{0,24}?(?:租金|租盤))/u,
  monthly_commitments: /(?:每月其他主要開支|其他主要開支|每月其他開支|其他開支)/u,
  care_education: /(?:育兒及教育開支|托兒(?:費|開支)?|育兒開支|教育開支|學費|課後照顧(?:費|開支)?|放學後照顧(?:費|開支)?|課後班|補習(?:費|開支)?|課外活動(?:費|開支)?)/u
});

export function hasIntakeFieldAlias(fieldId, text) {
  const alias = INTAKE_FIELD_ALIASES[fieldId];
  return typeof text === "string" && Boolean(alias?.test(text));
}

export function hasUnsupportedIntakeFrequency(text) {
  return typeof text === "string" && /(?:年薪|年收入|每年|全年|年度|季度|每週|每周|每星期|每兩週|每兩周|按金|押金|一次性|單次|一次過)/u.test(text);
}
