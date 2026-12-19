function node(tag, name, text) {
  const el = document.createElement(tag);
  if (name) el.className = name;
  if (text) el.textContent = text;
  return el;
}

export function questionCard(session, submit) {
  const form = node("form", "ns-interview");
  form.setAttribute("aria-label", "回覆顧問問題");
  const closed = !["pending", "partial"].includes(session.status);
  const fields = [];
  const title = node("strong", "", closed
    ? (session.status === "cancelled" ? "已取消提問" : "已回覆")
    : (session.questions.length > 1 ? "可以先答其中一題" : "選擇或輸入回答"));
  form.append(title);
  if (closed) return form;
  if (session.stale) title.textContent = "財務資料有更新，請取消舊問題，再按最新資料繼續。";
  for (const q of session.questions) {
    if (session.stale) break;
    if (Object.hasOwn(session.answers ?? {}, q.questionId)) continue;
    const group = node("fieldset");
    const legend = node("legend", "", q.prompt);
    group.append(legend);
    const options = node("div", "ns-interview-options");
    const controls = [];
    const custom = node("input", "ns-interview-text");
    custom.type = "text";
    custom.maxLength = 200;
    custom.placeholder = q.kind === "text" ? "輸入回答" : "或自行輸入";
    custom.setAttribute("aria-label", q.prompt + " — 自行輸入");
    const skip = node("input");
    skip.type = "checkbox";
    for (const option of q.options ?? []) {
      const label = node("label");
      const input = node("input");
      input.type = q.kind === "multi" ? "checkbox" : "radio";
      input.name = q.questionId;
      input.value = option.optionId;
      input.addEventListener("change", () => { custom.value = ""; skip.checked = false; });
      label.append(input, node("span", "", option.label));
      controls.push(input);
      options.append(label);
    }
    if (controls.length) group.append(options);
    custom.addEventListener("input", () => {
      for (const control of controls) control.checked = false;
      skip.checked = false;
    });
    group.append(custom);
    if (q.allowSkip) {
      const label = node("label", "ns-interview-skip");
      label.append(skip, node("span", "", "略過此題"));
      skip.addEventListener("change", () => {
        if (!skip.checked) return;
        for (const control of controls) control.checked = false;
        custom.value = "";
      });
      group.append(label);
    }
    form.append(group);
    fields.push(() => {
      const optionIds = controls.filter(c => c.checked).map(c => c.value);
      const text = custom.value.trim();
      const ref = { questionId:q.questionId, scopeId:q.scopeId };
      if (skip.checked) return { ...ref, action:"skip" };
      if (optionIds.length) return { ...ref, optionIds };
      if (text) return { ...ref, text };
      return null;
    });
  }
  const actions = node("div", "ns-interview-options");
  const send = node("button", "ns-button ns-button--primary ns-button--compact", "送出回答");
  send.type = "submit";
  const cancel = node("button", "ns-button ns-button--secondary ns-button--compact", "取消提問");
  cancel.type = "button";
  const note = node("span", "ns-interview-note");
  note.setAttribute("role", "status");
  if (!session.stale) actions.append(send);
  actions.append(cancel);
  form.append(actions, note);
  let last, busy = false;
  async function answer(cancelled) {
    if (busy) return;
    const answers = cancelled ? [] : fields.map(read => read()).filter(Boolean);
    if (!cancelled && !answers.length) {
      note.textContent = "請選擇、輸入回答或略過一題。";
      form.querySelector("input")?.focus();
      return;
    }
    const signature = JSON.stringify([cancelled, answers]);
    if (last?.signature !== signature) last = { signature, submissionId: "submission-" + crypto.randomUUID() };
    busy = true;
    form.inert = true;
    note.textContent = "正在傳送…";
    try {
      const {planId, conversationId, assistantMessageId, sessionId, revision} = session;
      await submit({ planId, conversationId, assistantMessageId, sessionId,
        expectedRevision: revision, submissionId: last.submissionId,
        ...(cancelled ? { action:"cancel" } : { answers }) });
    } catch (error) {
      note.textContent = error.message || "未能傳送，請再試。";
    } finally {
      form.inert = false;
      busy = false;
    }
  }
  form.addEventListener("submit", event => { event.preventDefault(); void answer(false); });
  cancel.addEventListener("click", () => void answer(true));
  return form;
}
