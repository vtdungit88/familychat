// Quy định mật khẩu (máy chủ kiểm tra lại đúng như vậy khi đăng ký)
export const passwordRule = "Mật khẩu từ 8 ký tự, có chữ hoa, chữ thường và ký tự đặc biệt (ví dụ @ # !)";
export const strong = (p: string) => p.length >= 8 && p.length <= 72 && /\p{Ll}/u.test(p) && /\p{Lu}/u.test(p) && /[^\p{L}\p{N}\s]/u.test(p);
