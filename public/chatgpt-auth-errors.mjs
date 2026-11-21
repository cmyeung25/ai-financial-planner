export const CHATGPT_AUTH_FAILURES = Object.freeze({
  cancelled: {
    title: "你取消了連接",
    detail: "你取消了 ChatGPT 連接。想再試的話，請返回 North Star 重新連接。這次連接沒有記錄下來。",
    status: "你取消了 ChatGPT 連接；這次連接沒有記錄下來。"
  },
  expired: {
    title: "連接等候太久",
    detail: "等候時間太長，這次連接已停止。請返回 North Star 再試。",
    status: "ChatGPT 連接等候太久，請再試一次。"
  },
  invalid_callback: {
    title: "未能確認連接結果",
    detail: "請返回剛才開啟的 North Star 視窗，再試一次。這次連接沒有記錄下來。",
    status: "未能確認 ChatGPT 的回覆，請再試一次。"
  },
  state_mismatch: {
    title: "未能確認連接結果",
    detail: "收到的回覆和剛才的連接不相符。這次連接沒有記錄下來；請返回 North Star 再試。",
    status: "收到的 ChatGPT 回覆不相符，請返回 North Star 再試。"
  },
  network: {
    title: "暫時未能連接",
    detail: "North Star 暫時連不到 OpenAI。請檢查網絡後返回 North Star 再試。這次連接沒有記錄下來。",
    status: "暫時連不到 OpenAI，請檢查網絡後再試。"
  },
  authorization_rejected: {
    title: "ChatGPT 沒有完成連接",
    detail: "ChatGPT 沒有完成這次連接。請返回 North Star 再試；這次連接沒有記錄下來。",
    status: "ChatGPT 沒有完成連接，請再試一次。"
  },
  exchange_rejected: {
    title: "ChatGPT 沒有完成連接",
    detail: "North Star 未能完成連接。請返回 North Star 再試；這次連接沒有記錄下來。",
    status: "North Star 未能完成 ChatGPT 連接，請再試一次。"
  },
  permission_missing: {
    title: "還未允許使用 ChatGPT",
    detail: "這次連接沒有允許 North Star 使用你的 ChatGPT 額度。請重新連接並查看畫面上的選項。",
    status: "這次連接沒有允許使用 ChatGPT，請重新連接並查看選項。"
  },
  identity_verification_failed: {
    title: "未能確認 ChatGPT 的回覆",
    detail: "North Star 未能確認這次 ChatGPT 連接，所以沒有記錄連接資料。請再試一次。",
    status: "未能確認 ChatGPT 的回覆，沒有記錄連接資料。請再試一次。"
  },
  account_mismatch: {
    title: "ChatGPT 帳戶不同",
    detail: "你這次選的帳戶和目前連接的帳戶不同。請返回 North Star，先解除連接，再連接想用的帳戶。",
    status: "這次選的 ChatGPT 帳戶不同，請先解除目前連接。"
  },
  local_save_failed: {
    title: "這部電腦未能記住連接",
    detail: "ChatGPT 已回覆，但 North Star 未能在這部電腦安全記錄連接資料。請用同一個 Windows 帳戶開啟 North Star，再試一次。",
    status: "這部電腦未能安全記錄 ChatGPT 連接，請用同一個 Windows 帳戶再試。"
  },
  unknown: {
    title: "未能連接 ChatGPT",
    detail: "North Star 沒有記錄這次連接。請返回 North Star 再試。如問題再出現，請提供代碼 NS-AUTH-UNKNOWN。",
    status: "未能連接 ChatGPT，這次沒有記錄連接資料。請再試；參考代碼 NS-AUTH-UNKNOWN。"
  }
});
