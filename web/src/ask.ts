// Hộp nhập thay cho prompt() (bản cài trên máy tính không hỗ trợ prompt)
export function ask(label: string, value = "", type: "text" | "password" = "text") {
  // iPhone đời rất cũ chưa có hộp thoại <dialog>
  if (!window.HTMLDialogElement) return Promise.resolve(window.prompt(label, value));
  return new Promise<string | null>((done) => {
    const d = document.createElement("dialog"); d.className = "ask";
    const form = document.createElement("form"); form.method = "dialog";
    const title = document.createElement("label"); title.textContent = label;
    const input = document.createElement(type === "password" ? "input" : "textarea") as HTMLInputElement;
    if (type === "password") input.type = "password";
    input.value = value; input.maxLength = 4000;
    const row = document.createElement("div"); row.className = "actions";
    const cancel = document.createElement("button"); cancel.type = "button"; cancel.textContent = "Huỷ"; cancel.onclick = () => d.close();
    const ok = document.createElement("button"); ok.className = "primary"; ok.value = "ok"; ok.textContent = "Đồng ý";
    row.append(cancel, ok); title.append(input); form.append(title, row); d.append(form); document.body.append(d);
    d.onclose = () => { done(d.returnValue === "ok" ? input.value : null); d.remove(); };
    d.showModal(); input.focus();
  });
}
