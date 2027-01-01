# FamilyChat (GitHub Pages + Supabase)

Ứng dụng chat: tự đăng ký, kết bạn, lập nhóm, gọi điện, quản lý máy tính khi được cấp quyền. Giao diện phát hành bằng GitHub Pages; tài khoản, dữ liệu, tệp nằm ở dự án Supabase
riêng `familychat` (zfeltssmgfqdctuskwgj, Singapore). Không dùng chung với dự án nào khác.

## Phát hành
1. Đẩy mã lên nhánh `main` của repo (repo phải public nếu dùng GitHub Pages miễn phí).
2. Settings → Pages → Source: **GitHub Actions**. Workflow `pages.yml` tự build và phát hành.
3. Tên miền riêng (ví dụ `chat.vnptluongson.cloud`): thêm bản ghi CNAME trỏ về `<tài-khoản>.github.io`, rồi điền vào Settings → Pages → Custom domain.

## Tài khoản, bạn bè, nhóm
- Ai cũng tự đăng ký được (tên đăng nhập + mật khẩu từ 8 ký tự có chữ hoa, chữ thường, ký tự đặc biệt). Không dùng số điện thoại, email.
- Kết bạn bằng tên tài khoản ở Danh bạ. Nhắn riêng chỉ giữa bạn bè.
- Nhóm: ai cũng tạo được; chủ nhóm đổi tên, mời ra, xoá nhóm, chuyển quyền, đổi hoặc tắt mã nhóm. Thành viên thêm được bạn của mình; người khác vào bằng mã nhóm.
- `vtdungit` là quản trị hệ thống duy nhất: khoá, xoá, đặt lại mật khẩu tài khoản. Không đọc được trò chuyện trong ứng dụng.

**Khi có thay đổi người dùng cần biết:** thêm một dòng ngắn vào `news` trong `web/src/News.tsx` (id tăng dần). Người dùng thấy như một tin nhắn mới.

## Giới hạn
- Chưa có mã hoá đầu cuối; người quản dự án Supabase đọc được dữ liệu.
- Gọi điện chỉ dùng STUN: có thể không nối được qua 4G. Thêm TURN bằng biến build `VITE_ICE_SERVERS` (JSON).
  Giá trị đó nằm công khai trong trang web, nên dùng thông tin TURN ngắn hạn hoặc chuyển sang cấp qua Edge Function.
- Thông báo đẩy: khi ứng dụng đóng, cuộc gọi đến chỉ hiện thông báo (không đổ chuông toàn màn hình như ứng dụng gốc) và người gọi chờ tối đa 45 giây. iPhone phải thêm vào màn hình chính (iOS 16.4+) mới nhận được. Chưa thử trên điện thoại thật.
- Đăng ký mở cho mọi người có đường link và dùng chung dung lượng. Mỗi người tối đa 200 MB tệp còn hạn.
- Gói miễn phí: 500 MB dữ liệu, 1 GB tệp (ứng dụng chặn ở 900 MB), tệp tối đa 50 MB; dự án có thể bị tạm dừng nếu lâu không dùng;
  không có sao lưu tự động.
- Quên mật khẩu: nhờ quản trị hệ thống đặt lại. Quản trị hệ thống quên thì đặt lại trong Supabase Dashboard → Authentication → Users.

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
2. Chọn nhóm ở ô **Cấp quyền quản lý cho chủ nhóm**. Chủ nhóm (và 1 thành viên được chủ nhóm giao) khoá/mở, hẹn tắt, đặt giờ, xem thời gian theo ứng dụng.
- Chủ máy thu hồi quyền được; nếu người quản lý đã đặt mã mở khoá thì phải nhập đúng mã. Thu hồi thì mọi khoá và lịch bị bỏ, nhóm có thông báo.
- Máy được quản lý hiện rõ trạng thái ở khay hệ thống; chỉ ghi tên ứng dụng và thời lượng.
- Chống gỡ: trên máy đó, bấm chuột phải biểu tượng khay → **Bật chống gỡ**, nhập mật khẩu quản trị Windows. Chỉ hiệu quả khi người dùng máy là tài khoản Windows thường. Trước khi cập nhật hay gỡ, chọn **Tắt chống gỡ**.
- Người quản lý nhận thông báo khi ứng dụng bị gỡ, chống gỡ bị tắt, hoặc máy mất kết nối quá 3 phút không rõ lý do. Giữ nút nguồn hay rút điện thì không chặn được.
- Không bật được máy từ xa.

## Tự cập nhật
- Trang web: ứng dụng đang mở tự tải bản mới khi không có ai thao tác.
- Bản Windows (từ 1.3): tự tải và cài khi máy rảnh. Máy đang bật chống gỡ thì cần cha mẹ chọn **Cập nhật ngay** ở khay và nhập mật khẩu quản trị.

## Đã kiểm tra / chưa kiểm tra
Đã: phân quyền RLS; đăng ký, duyệt, nhắn tin, tải tệp, đặt lại mật khẩu, từ chối, xoá tệp hết hạn qua API thật.
Chưa: giao diện này trên trình duyệt với Supabase thật, realtime, gọi điện, thiết bị di động.
