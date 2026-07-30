# Kiến trúc Galaxy Chicken

## Phạm vi

Repository này là monorepo gồm bốn ứng dụng độc lập:

- `apps/user-web`: giao diện React dành cho người dùng.
- `apps/user-api`: REST API, Socket.IO và xử lý tệp của người dùng.
- `apps/admin-web`: giao diện React dành cho quản trị viên.
- `apps/admin-api`: REST API quản trị.
- `database`: schema và dữ liệu khởi tạo SQL Server.

Mỗi ứng dụng có cấu hình, dependency và vòng đời triển khai riêng. Mã nguồn
không phụ thuộc đường dẫn tuyệt đối trên máy phát triển.

## Luồng dữ liệu

1. Trình duyệt xác thực qua REST API và nhận cookie phiên `HttpOnly`,
   `SameSite`; JavaScript không đọc được JWT.
2. REST, media riêng tư và Socket.IO gửi cookie bằng credential mode. Bearer
   token chỉ còn là cơ chế tương thích cho API client không phải trình duyệt.
3. Socket.IO xác thực cookie và kiểm tra lại phiên bản token; server không tin
   `userId` hay payload realtime do client tự gửi.
4. API sử dụng câu lệnh SQL có tham số. Mọi thao tác thay đổi nhiều bảng, đặc
   biệt là ví và thanh toán, phải chạy trong một SQL transaction.
5. Tệp nhị phân nằm trong vùng upload; SQL Server chỉ lưu metadata và URL.
6. Rate limit, OTP, reset token và idempotency được lưu bền vững trong SQL ở
   production để nhiều API instance dùng chung trạng thái.

### Idempotency cho thao tác tài chính

- Mỗi ý định nạp thử, tặng quà, yêu cầu payout, mua Premium, boost hoặc thay đổi
  ngân sách quảng cáo phải có một `Idempotency-Key` từ 8 đến 128 ký tự.
- Client tạo key một lần cho một ý định và giữ nguyên key đó cho mọi lần retry.
  Một ý định mới, kể cả có payload giống hệt, phải dùng key mới.
- API khóa key theo `(UserId, Scope, IdempotencyKey)`. Claim, thay đổi ví, bản ghi
  ledger/nghiệp vụ và response dùng để replay được commit trong cùng một SQL
  transaction `SERIALIZABLE`.
- Nếu process dừng trước commit, toàn bộ nghiệp vụ và claim cùng rollback. Nếu
  response bị mất sau commit, lần retry nhận lại đúng status/body đã lưu mà
  không trừ hoặc cộng số dư lần nữa. Key hoàn tất được giữ 7 ngày.
- Dùng lại cùng key với method, URL hoặc body khác bị từ chối bằng `409`.

## Ranh giới trách nhiệm

- `config`: đọc và xác minh cấu hình môi trường.
- `middleware`: xác thực, phân quyền, giới hạn request và xử lý lỗi.
- `routes`: ánh xạ HTTP, validate request và gọi nghiệp vụ.
- `services`: nghiệp vụ cần tái sử dụng hoặc cần transaction.
- `sockets`: kết nối thời gian thực, trạng thái online và signaling.
- `utils`: hàm thuần, không chứa nghiệp vụ hoặc truy cập database.

## Quy ước an toàn

- Không lưu secret hoặc URL tunnel tạm trong Git.
- Không nối chuỗi dữ liệu người dùng vào SQL.
- Không tin ID chủ thể được gửi trong body nếu đã có ID từ token.
- Mọi truy vấn dữ liệu riêng tư phải kiểm tra quyền sở hữu/thành viên.
- Không cập nhật số dư bằng chuỗi thao tác rời rạc ngoài transaction.
- Route quản trị phải kiểm tra quyền cụ thể cho hành động thay đổi dữ liệu.
