// Model-authored qualitative prose. Validate whole words rather than filling sentence
// templates. This restricts vocabulary, not the validity of the model's reasoning.
const words = new Set(`可以 建議 不妨 試試 先 再 然後 另外 同時 逐項 分開 按 按月 用 以 把 將 從 到
跟 同 和 與 及 加上 包括 當作 作為 當成 做 當 的 嘅 來 去 為 作 靠 由 在 於 時 時候 後 前 內 每月 每個月 每年 每期
如果 假如 若 萬一 當 即使 遇到 出現 仍 仍然 還 也 都 才 才能 才會 就 便 就能 便能 就可以 咁 這樣 這樣做 這筆 這些
方便 有助 有助於 讓 避免 減少 以免 因為 所以 而 而非 或 或者 只 只用 只看 比較 容易 清楚 更 更容易 較 容易看出 看出 看清 看清楚
看 看看 再看 睇 睇下 睇清楚 檢視 檢查 了解 分辨 區分 判斷 評估 估算 估計 計算 算出 找出 想一想 衡量
是否 是不是 能否 會否 夠不夠 需要 可能 要 需 多少 幾多 多久 幾耐 哪些 哪一部分 哪部分 哪個 邊啲 何時 哪幾個月
有 有沒有 會有 沒有 不足 不足以 不夠 唔夠 低於 高於 足以 足夠 能 能夠 可 應付 支付 覆蓋 應付到 支撐 維持 負擔 應對
列出 整理 分為 分成 分開 分列 分類 分清 拆開 對照 比對 比較 排列 排好 優先 優先處理 保留 預留 留下 留起 撥出 提早 準備 動用
延後 推遲 調整 削減 安排 規劃 補上 填補 補足 補 貼補 做好 扣除 減去 相減 分攤 平均 攤分 分配 撥入 留作 留給 用來 用作 預備
每筆 部分 主要 基本 必要 必需 不可避免 必須 必付 固定 恆常 穩定 日常 彈性 非必要 可選 額外 定期 每月必付
生活費 生活開支 生活 開支 支出 費用 款項 項目 付款 日子 時間 時點 月份 月 月初 月底 期間 長短 持續 前後 先後 次序
預算 實際 花費 差額 差距 缺口 不足額 餘額 結餘 剩餘 盈餘 緩衝 空間 壓力 風險 周轉 儲備 儲蓄 存款 現金 現金流 應急金 應急備用金
收入 入息 來源 收入來源 高 低 較高 較低 低收入 波動 變化 短期 長期 臨時 可用 所需 足夠 水平
重點 是 在於 金額 總額 基準 起點 基礎 底線 上限 參考 目標 需求 狀況 情況 實際上 還款 供款 貸款 分期
淡季 旺季 淡旺季 平常 平時 一般 正常 退休 退休後 交通 交通費 家用 育兒`.split(/\s+/u));

const conversational = new Set([...words, ...`咁樣 咁樣做 睇到 睇吓 睇清 睇睇 睇得出
邊類 邊幾類 哪幾類 類別 兩類 分 列明 分辨 標明 退休前 退休金 固定收入 穩定收入
仍然 會 唔會 係咪 仲 仲要 照付 繼續 保持 改變 改善 變動 減少 增加 轉變 常規
醫療 飲食 住屋 保費 水電 通勤 衣食住行 生活成本 生活水平 支付 負擔得起
入帳時間 相差 可調整 縮減 可延後 延遲 暫緩 推遲 非必要開支 支出項目
知道 清楚 分別 能夠 反映 對比 影響 預計 預期 預留 起碼 優先次序 頂 撐 支持
剩低 剩下 筆錢 應急 儲起 補貼 應付 安排好 預先 月數 按時 開銷 變成
預算分配 退休生活費 檢討 方便 先至 至 先可以 呢啲 呢個 會唔會 平均值
扣除 成本 收支 必要支出 平衡 可調動 可以延後 並`.split(/\s+/u)]);

function lexicalMatch(clause, vocabulary=words) {
  const ends = new Set([0]);
  for (const start of ends) {
    for (let i=start+1;i<=Math.min(start+6,clause.length);i++)
      if(vocabulary.has(clause.slice(start,i))) ends.add(i);
  }
  return ends.has(clause.length);
}

// Only complete qualitative suggestions survive. Never split an unsafe clause off
// a sentence or turn an incomplete hypothetical into an unconditional action.
export function qualitativeAdvice(text,intent,evidence,previous="") {
  if(typeof text!=="string" || text.length>160 ||
      !["retirement","seasonal"].includes(intent) ||
      (intent==="seasonal" && !evidence.has("lean"))) return null;
  const accepted=new Set();
  for(const raw of text.split("。").slice(0,-1)){
    const sentence=raw.trim();
    if(!sentence || previous.includes(sentence) || accepted.has(sentence)) continue;
    if(intent==="retirement" ? /[淡旺]季/u.test(sentence) : /退休/u.test(sentence)) continue;
    if([["交通","transport"],["家用","household"],["育兒","childcare"]]
        .some(([name,key])=>sentence.includes(name)&&!evidence.has(key))) continue;
    const clauses=sentence.split("，");
    if(clauses.length>5 || clauses.some(c=>!c || !lexicalMatch(c,conversational))) continue;
    if(/^(如果|假如|若|萬一|當)/u.test(clauses[0])) clauses.shift();
    if(!clauses.length || !/^(?:先|再|可以|建議|不妨|試試|把|將|用|以|按|列出|比較|對照)/u.test(clauses[0])) continue;
    if(clauses.some(c=>/(?:足夠|不足|足以|不夠|唔夠|高於|低於|超出|沒有|有缺口|有結餘|有盈餘|等於)/u.test(c))) continue;
    if(clauses.slice(1).some(c=>!/^(?:先|再|可以|建議|不妨|然後|並|同時|將|把|用|以|避免|方便|有助|咁|這樣|讓|才|看看|睇|比較|檢視|對照|分開|列出|估算)/u.test(c))) continue;
    accepted.add(sentence);
    if(accepted.size===2) break;
  }
  const result=[...accepted].join("。");
  return result && (intent==="retirement" ? result.includes("退休") : /[淡旺]季/u.test(result))
    ? result+"。" : null;
}

export function advisorExplanation(text, intent, evidence) {
  if (typeof text!=="string" || text.length>160 || !text.endsWith("。")) return null;
  if (intent==="seasonal") {
    if(!evidence.has("lean") || !/[淡旺]季/u.test(text) || text.includes("退休")) return null;
  } else if(intent==="retirement") {
    if(!text.includes("退休") || /[淡旺]季/u.test(text)) return null;
  } else return null;
  for(const [topic,key] of [["交通","transport"],["家用","household"],["育兒","childcare"]])
    if(text.includes(topic) && !evidence.has(key)) return null;
  const sentences=text.slice(0,-1).split("。");
  if(sentences.length>3 || new Set(sentences).size!==sentences.length) return null;
  for(const sentence of sentences) {
    const clauses=sentence.split("，");
    if(clauses.some(c=>!c || !lexicalMatch(c))) return null;
    const hypothetical=/^(?:如果|若|假如|萬一|當|即使)/u.test(sentence);
    if(hypothetical && clauses.length===1) return null;
    if(!/^(?:先|再|可以|不妨|建議|試試|把|將|用|以|按|列出|比較|對照|另外|這樣|方便|有助|避免)/u.test(clauses[hypothetical?1:0])) return null;
    // No categorical diagnosis of the user's balance or ability to pay.
    if(clauses.slice(hypothetical?1:0).some(c=>/(?:收入|現金|儲備|預算|結餘|存款)(?:仍然|仍|都)?(?:不足|不夠|唔夠|足夠|足以|低於|高於|有缺口)/u.test(c))) return null;
  }
  return text;
}
