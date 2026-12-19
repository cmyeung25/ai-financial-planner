export function createConsentManagedModel(model) {
  const consentRequired = ["local-openai-compatible", "chatgpt-plan"].includes(model.providerMode);
  const providerLabel = model.providerMode === "chatgpt-plan" ? "ChatGPT 用量" : "本機模型";
  let consentGranted = false;
  let consentController = new AbortController();

  return {
    providerMode: model.providerMode,
    modelId: model.modelId,
    reasoningEffort: model.reasoningEffort ?? null,
    get consentRequired() { return consentRequired; },
    get consentGranted() { return consentRequired && consentGranted; },
    setConsent(granted) {
      if (!consentRequired) return false;
      if (granted === consentGranted) return true;
      if (granted) {
        consentController = new AbortController();
        consentGranted = true;
      } else {
        consentGranted = false;
        consentController.abort(new Error(providerLabel + "同意已撤回。"));
      }
      return true;
    },
    async complete(request) {
      if (consentRequired && !consentGranted) {
        throw new Error(model.providerMode === "chatgpt-plan"
          ? "ChatGPT 對話傳送目前未在設定中開啟。"
          : "使用本機模型前，請先閱讀資料範圍並明確同意資料傳送。");
      }
      if (!consentRequired) return model.complete(request);

      const signals = [request.signal, consentController.signal].filter(Boolean);
      const signal = signals.length > 1 ? AbortSignal.any(signals) : signals[0];
      const response = await model.complete({ ...request, signal });
      if (signal?.aborted || !consentGranted) {
        throw new Error(providerLabel + "同意已撤回；已忽略尚未完成的回覆。");
      }
      return response;
    }
  };
}
