// Xem trước ảnh chụp màn hình rồi mới gửi
export function preview(blob: Blob) {
  if (!window.HTMLDialogElement) return Promise.resolve(window.confirm("Gửi ảnh chụp màn hình?"));
  return new Promise<boolean>((done) => {
    const d = document.createElement("dialog"); d.className = "ask";
    const form = document.createElement("form"); form.method = "dialog";
    const img = document.createElement("img"); img.src = URL.createObjectURL(blob); img.alt = "Ảnh chụp màn hình";
    const row = document.createElement("div"); row.className = "actions";
    const cancel = document.createElement("button"); cancel.value = ""; cancel.textContent = "Huỷ";
    const ok = document.createElement("button"); ok.className = "primary"; ok.value = "ok"; ok.textContent = "Gửi ảnh";
    row.append(cancel, ok); form.append(img, row); d.append(form); document.body.append(d);
    d.onclose = () => { URL.revokeObjectURL(img.src); done(d.returnValue === "ok"); d.remove(); };
    d.showModal();
  });
}
