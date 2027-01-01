// Ảnh đại diện: lấy từ danh bạ đã tải, không có thì hiện chữ cái đầu
export const avatars = new Map<string, string>();

export function Avatar({ id, src, label, className = "" }: { id?: string; src?: string | null; label: string; className?: string }) {
  const url = src ?? (id ? avatars.get(id) : undefined);
  return <span className={"avatar " + className}>{url ? <img src={url} alt="" /> : [...label][0]}</span>;
}

/** Cắt vuông giữa ảnh rồi thu nhỏ, đủ nhẹ để lưu thẳng trong cơ sở dữ liệu */
export async function shrink(file: File) {
  const bitmap = await createImageBitmap(file).catch(() => { throw new Error("Không đọc được ảnh này"); });
  const side = Math.min(bitmap.width, bitmap.height), c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff"; g.fillRect(0, 0, 128, 128);
  g.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 128, 128);
  return c.toDataURL("image/jpeg", 0.82);
}

export function pickImage() {
  return new Promise<File | null>((done) => {
    const i = document.createElement("input");
    i.type = "file"; i.accept = "image/*";
    i.onchange = () => done(i.files?.[0] ?? null);
    i.click();
  });
}
