export function advisorDisclosure(mode) {
  const composerText = "AI 可能會出錯，請核對重要資料。";
  if (mode === "local-openai-compatible") return {
    label: "這部電腦上的 AI 助手", composerText,
    privacyText: "目前這段對話的近期內容、相關計劃記憶和財務資料會交給這部電腦上的 AI 處理，不會送到網上其他地方。",
    cardText: "由這部電腦上的 AI 處理。"
  };
  if (mode === "chatgpt-plan") return {
    label: "ChatGPT 助手", composerText,
    privacyText: "選用 ChatGPT 傳送時，訊息、近期對話及相關財務資料會傳到 OpenAI，並使用你的 ChatGPT 額度。計劃保存在這部電腦。",
    cardText: "使用 ChatGPT 處理，計劃保存在這部電腦。"
  };

  return {
    label: "離線示範助手",
    privacyText: "目前使用離線示範助手，沒有連接 AI 模型。每份計劃的多段對話和計劃記憶都留在這部電腦，不會傳到其他地方。",
    composerText: "對話和計劃記憶會跟隨計劃記錄在這部電腦。目前使用離線示範助手，沒有連接 AI 模型，不會把資料傳到 AI 服務。",
    cardText: "這是離線示範，還未連接 AI。"
  };
}
