# Chính sách bảo mật

## Cấu hình

Sao chép các tệp `.env.example` thành `.env` trên máy chạy ứng dụng. Không
commit `.env`. `JWT_SECRET` phải là chuỗi ngẫu nhiên dài tối thiểu 32 ký tự.

API key dùng bởi trình duyệt phải bị giới hạn theo domain, quota và loại API.
API key bí mật phải được gọi qua backend.

## Báo cáo lỗ hổng

Không đưa token, mật khẩu, OTP, chuỗi kết nối hoặc dữ liệu cá nhân vào log và
issue. Khi phát hiện key từng xuất hiện trong frontend, phải thu hồi key cũ
trước khi phát hành bản mới.

## Kiểm soát bắt buộc

- JWT nằm trong cookie `HttpOnly` cho REST, media và Socket.IO; không lưu token
  đăng nhập trong `localStorage`.
- Kiểm tra quyền sở hữu/thành viên ở server.
- SQL có tham số và danh sách cho phép đối với sort/filter động.
- Transaction và khóa phù hợp cho số dư, thanh toán, quà tặng và payout.
- Giới hạn kích thước, MIME type và phần mở rộng file tải lên.
- CORS theo danh sách origin cấu hình trong production.
- Rate limit cho xác thực, upload, tìm kiếm và thao tác xã hội.

## Theo dõi dependency

Chạy `npm run security:audit` trong mỗi đợt phát hành. Lệnh này kiểm tra cả
dependency runtime lẫn công cụ build/development.

Tại thời điểm kiểm định ngày 28/07/2026, npm báo
`GHSA-qwww-vcr4-c8h2` cho `react-router@7.18.1`. Cảnh báo chỉ tác động tới
React Server Components (RSC) mode và việc thực thi Server Actions. Hai ứng dụng
web trong monorepo này là SPA được build bằng Vite, không bật RSC, không có
Server Actions và không chạy React Router ở phía server; vì vậy đường khai thác
được mô tả không tồn tại trong kiến trúc hiện tại.

Không hạ về `7.11.0` theo gợi ý tự động của npm vì bản đó chịu các cảnh báo cũ
rộng hơn. Tiếp tục theo dõi bản vá ổn định mới hơn `7.18.1`, nâng cấp ngay khi
được phát hành và chạy lại toàn bộ quality gate.
