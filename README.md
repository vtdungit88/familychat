# FamilyChat (GitHub Pages + Supabase)

Ứng dụng chat riêng của gia đình. Giao diện phát hành bằng GitHub Pages; tài khoản, dữ liệu, tệp nằm ở dự án Supabase
riêng `familychat` (zfeltssmgfqdctuskwgj, Singapore). Không dùng chung với dự án nào khác.

## Phát hành
1. Đẩy mã lên nhánh `main` của repo (repo phải public nếu dùng GitHub Pages miễn phí).
2. Settings → Pages → Source: **GitHub Actions**. Workflow `pages.yml` tự build và phát hành.
3. Tên miền riêng (ví dụ `chat.vnptluongson.cloud`): thêm bản ghi CNAME trỏ về `<tài-khoản>.github.io`, rồi điền vào Settings → Pages → Custom domain.

## Cài đặt lần đầu
Mở trang, nhập mã cài đặt (chỉ dùng được một lần), tạo chủ gia đình, chép lại mã gia đình.
Nên tắt Authentication → Sign In / Providers → "Allow new users to sign up" trên Supabase
(ứng dụng tạo tài khoản qua Edge Function nên không bị ảnh hưởng).

## Giới hạn
- Chưa có mã hoá đầu cuối; người quản dự án Supabase đọc được dữ liệu.
- Gọi điện chỉ dùng STUN: có thể không nối được qua 4G. Thêm TURN bằng biến build `VITE_ICE_SERVERS` (JSON).
  Giá trị đó nằm công khai trong trang web, nên dùng thông tin TURN ngắn hạn hoặc chuyển sang cấp qua Edge Function.
- Thông báo đẩy: khi ứng dụng đóng, cuộc gọi đến chỉ hiện thông báo (không đổ chuông toàn màn hình như ứng dụng gốc) và người gọi chờ tối đa 45 giây. iPhone phải thêm vào màn hình chính (iOS 16.4+) mới nhận được. Chưa thử trên điện thoại thật.
- Gói miễn phí: 500 MB dữ liệu, 1 GB tệp (ứng dụng chặn ở 900 MB), tệp tối đa 50 MB; dự án có thể bị tạm dừng nếu lâu không dùng;
  không có sao lưu tự động.
- Chủ gia đình quên mật khẩu: đặt lại trong Supabase Dashboard → Authentication → Users.

## Phát triển
`npm ci && npm run dev` · `npm run typecheck` · `npm run build`
Schema: `supabase/migrations/` (đã áp dụng). Hàm: `supabase/functions/` (đã triển khai).

## Cài vào điện thoại và bật thông báo
- Android (Chrome): mở trang, bấm **Cài đặt** ở dải thông báo, rồi **Cho phép** thông báo.
- iPhone (Safari): (⋯ →) Chia sẻ → Thêm vào MH chính, mở từ biểu tượng, đăng nhập, bấm **Cho phép**.
- Mở từ Zalo/Facebook thì chọn "Mở bằng trình duyệt" trước.

## Bản cho Windows (chạy ngầm)
Tải: https://github.com/vtdungit88/familychat/releases/download/desktop/FamilyChat-Setup.exe
Bấm X thì thu xuống khay hệ thống và vẫn nhận tin, cuộc gọi; tự chạy khi bật máy (tắt được ở menu khay). Bản cài chưa ký số nên Windows có thể cảnh báo: bấm "More info" → "Run anyway".

## My Cloud, thu hồi tin nhắn
- My Cloud: chỉ chủ tài khoản đọc được trong ứng dụng, tệp không tự xoá, tối đa 200 MB mỗi người. Người quản dự án Supabase, hoặc quản trị viên đặt lại mật khẩu của bạn, vẫn có thể xem.
- Chạm vào tin nhắn: sao chép, chỉnh sửa, thu hồi (với mọi người), xoá ở phía tôi.

## Quản lý máy tính (Windows)
1. Cài FamilyChat cho Windows trên máy cần quản lý, đăng nhập tài khoản người dùng máy, mở **Máy tính** → **Đưa máy này vào quản lý**.
2. Quản trị viên vào mục **Máy tính** trên điện thoại: khoá/mở, hẹn tắt, đặt giờ dùng, xem thời gian theo ứng dụng.
- Máy được quản lý hiện rõ trạng thái ở khay hệ thống; chỉ ghi tên ứng dụng và thời lượng.
- Cha mẹ cùng xem: chủ gia đình vào Cài đặt → Thành viên → **Cấp quản trị**.
- Chống gỡ: trên máy của con, bấm chuột phải biểu tượng khay → **Bật chống gỡ**, nhập mật khẩu quản trị Windows. Chỉ hiệu quả khi con dùng tài khoản Windows thường. Trước khi cập nhật hay gỡ ứng dụng, chọn **Tắt chống gỡ**.
- Cha mẹ nhận thông báo khi ứng dụng bị gỡ, chống gỡ bị tắt, hoặc máy mất kết nối quá 3 phút không rõ lý do. Giữ nút nguồn hay rút điện thì không chặn được.
- Không bật được máy từ xa. Người có quyền quản trị Windows, hoặc biết dùng Task Manager, có thể tắt ứng dụng hay gỡ cài đặt: nên cho con dùng tài khoản Windows thường và theo dõi trạng thái ngoại tuyến.

## Tự cập nhật
- Trang web: ứng dụng đang mở tự tải bản mới khi không có ai thao tác.
- Bản Windows (từ 1.3): tự tải và cài khi máy rảnh. Máy đang bật chống gỡ thì cần cha mẹ chọn **Cập nhật ngay** ở khay và nhập mật khẩu quản trị.

## Đã kiểm tra / chưa kiểm tra
Đã: phân quyền RLS; đăng ký, duyệt, nhắn tin, tải tệp, đặt lại mật khẩu, từ chối, xoá tệp hết hạn qua API thật.
Chưa: giao diện này trên trình duyệt với Supabase thật, realtime, gọi điện, thiết bị di động.
