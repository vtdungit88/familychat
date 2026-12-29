# Product Requirements — FamilyChat MVP

## 1. Mục tiêu
Ứng dụng liên lạc khép kín cho một gia đình hoặc một nhóm gia đình được quản trị. Không dùng OAuth bắt buộc từ Google, Meta, Zalo.

## 2. Vai trò
- OWNER: người tạo gia đình, toàn quyền quản trị.
- ADMIN: duyệt thành viên, quản lý nhóm và nội dung theo chính sách.
- MEMBER: chat, gọi, gửi/nhận tệp trong phạm vi được cấp.

## 3. Luồng tham gia
1. Owner tạo gia đình và nhận mã mời ngẫu nhiên.
2. Owner gửi mã qua kênh riêng cho người thân.
3. Người mới tạo tài khoản cá nhân và nhập mã mời.
4. Yêu cầu ở trạng thái PENDING.
5. Owner/Admin duyệt; chỉ ACTIVE mới truy cập dữ liệu.
6. Mã mời có thể thu hồi và sinh mã mới.

## 4. MVP bắt buộc
- Đăng ký/đăng nhập/đăng xuất, đổi mật khẩu, quên mật khẩu qua email hoặc quy trình admin.
- Gia đình, mã mời, phê duyệt thành viên, khóa thành viên.
- Chat 1-1 và nhóm, lịch sử phân trang, gửi/nhận realtime.
- Trạng thái sent/delivered/read; đang nhập; online.
- Gửi ảnh và file, xem trước, tải về; giới hạn loại và dung lượng.
- Video call 1-1; nhóm call là giai đoạn sau nếu cần.
- Push notification/PWA notification khi được cấp quyền.
- Tự xóa tệp máy chủ sau 30 ngày.
- Responsive desktop/tablet/mobile.

## 5. Ngoài phạm vi MVP
- Đồng bộ danh bạ điện thoại.
- Mạng xã hội công khai, tìm người lạ.
- Thanh toán, quảng cáo.
- E2EE đa thiết bị hoàn chỉnh (đưa vào phase riêng).
- Gọi nhóm quy mô lớn.

## 6. Quy tắc dữ liệu
- Tin nhắn text: giữ đến khi người dùng/admin xóa theo chính sách.
- File: hết hạn 30 ngày kể từ lúc upload thành công.
- Tải về thiết bị là bản sao ngoài quyền kiểm soát máy chủ.
- Thông báo phải nói rõ ảnh/video trên server tự xóa, không xóa bản tải về.
- Audit log cho hành động quản trị, không ghi nội dung riêng tư.

## 7. Tiêu chí nghiệm thu
- Thành viên gia đình A không truy cập được gia đình B.
- Tài khoản pending/suspended không đọc/gửi tin nhắn.
- Không thể tải file bằng URL sau khi hết hạn.
- File object bị xóa bởi worker và lifecycle rule.
- API/socket đều xác thực và kiểm tra quyền.
- Video call hoạt động qua Wi-Fi và mạng di động, có TURN.
- Không có secret mặc định trong production.
