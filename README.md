# Galaxy Chicken Platform

Phiên bản cấu trúc lại của Galaxy Chicken theo dạng monorepo. Giao diện và các
luồng sản phẩm cũ được giữ lại; phần cấu hình, bảo mật, dữ liệu thời gian thực,
quản trị và giao dịch được tách rõ để phù hợp với một dự án thực tế.

## Cấu trúc

```text
apps/
  user-web/    React + Vite cho người dùng
  user-api/    Express + Socket.IO + SQL Server
  admin-web/   React + Vite cho quản trị viên
  admin-api/   Express API quản trị
database/      Schema, migration và hướng dẫn SQL Server
docs/          Kiến trúc và chính sách bảo mật
scripts/       Chạy local, quality gate và bootstrap admin
```

## Yêu cầu

- Node.js 20.19 trở lên (hoặc 22.12 trở lên) và npm 10 trở lên.
- Microsoft SQL Server 2019 trở lên cho production. SQL Server 2014 chỉ được
  hỗ trợ để phát triển/nâng cấp dữ liệu cũ và không còn là nền tảng production an toàn.
- Redis dùng TLS (`rediss://`) cho Socket.IO khi chạy production.
- Gmail App Password nếu sử dụng các luồng OTP email.
- API key OpenWeather/Gemini nếu sử dụng thời tiết và Galaxy AI.
- Google Maps browser key đã giới hạn domain nếu sử dụng bản đồ.

## Khởi tạo local

1. Cài dependency:

   ```powershell
   npm install
   ```

2. Khởi tạo database theo [hướng dẫn database](database/README.md).

3. Sao chép và điền cấu hình:

   ```powershell
   Copy-Item apps/user-api/.env.example apps/user-api/.env
   Copy-Item apps/admin-api/.env.example apps/admin-api/.env
   Copy-Item apps/user-web/.env.example apps/user-web/.env
   Copy-Item apps/admin-web/.env.example apps/admin-web/.env
   ```

   Dùng hai `JWT_SECRET` ngẫu nhiên, riêng biệt, tối thiểu 32 ký tự. Không dùng
   giá trị mẫu ở production.

   Ở production, `ALLOWED_ORIGINS` là bắt buộc và chỉ nhận origin HTTPS.
   `DB_ENCRYPT` mặc định bật, `DB_TRUST_CERTIFICATE` mặc định tắt. Nếu API đứng
   sau reverse proxy, đặt `TRUST_PROXY` bằng đúng số hop tin cậy (thường là `1`),
   không đặt `true`.

   Với Gmail, đặt `EMAIL_USER` là địa chỉ gửi và `EMAIL_PASS` là App Password
   16 ký tự (không dùng mật khẩu đăng nhập Gmail). Có thể xác nhận cấu hình và gửi
   một thư kiểm tra về chính tài khoản gửi bằng:

   ```powershell
   npm run email:test
   ```

   Áp dụng các migration còn thiếu sau khi cấu hình kết nối database:

   ```powershell
   npm run db:migrate
   ```

4. Tạo super admin đầu tiên. Điền tạm bốn biến `ADMIN_BOOTSTRAP_*` trong
   `apps/admin-api/.env`, chạy lệnh sau, rồi xóa các biến chứa mật khẩu:

   ```powershell
   npm run db:create-admin
   ```

5. Chạy cả bốn ứng dụng:

   ```powershell
   npm run dev
   ```

   Trên Windows, cũng có thể nhấp đúp `start-local.cmd`; launcher này tự tìm
   Node/npm được cài kèm Visual Studio và không phụ thuộc vào `PATH`. Dùng
   `stop-local.cmd` để dừng toàn bộ bốn dịch vụ chạy nền.

| Dịch vụ | Địa chỉ local |
|---|---|
| User Web | `http://localhost:3000` |
| User API | `http://localhost:5000` |
| Admin Web | `http://localhost:3001` |
| Admin API | `http://localhost:5001` |

Vite proxy `/api`, `/uploads` và `/socket.io` đến đúng API trong lúc phát triển.

### Chọn driver SQL Server

- Dùng `DB_DRIVER=tedious` khi SQL Server mở TCP; cấu hình `DB_PORT` hoặc
  `DB_INSTANCE` tương ứng.
- Dùng `DB_DRIVER=msnodesqlv8` trên Windows khi kết nối SQL Server
  Express local qua shared memory/named instance. Cách này phù hợp với SQL
  Server 2014 không mở TCP và cần Microsoft SQL Server Native Client/ODBC
  driver trên máy.
- Production bắt buộc dùng `DB_DRIVER=tedious`, `DB_ENCRYPT=true` và
  `DB_TRUST_CERTIFICATE=false` để API có thể cưỡng chế xác minh TLS.
- Không dùng đồng thời port và named instance với driver `tedious`; adapter
  database sẽ tự chọn đúng cơ chế theo cấu hình.

## Lệnh kiểm tra

```powershell
npm run check
npm test
npm run security:audit
npm run build
npm run ci
```

`npm run check` kiểm tra secret viết trực tiếp, file rỗng và cú pháp backend.
`npm test` chạy unit test backend, logic responsive frontend và kiểm tra kích thước asset PWA.
`npm run security:audit` chặn cảnh báo dependency chưa được
thẩm định. `npm run build` tạo bundle production cho hai web.

## Ghi chú vận hành

- Dùng `/health/live` cho liveness probe không phụ thuộc database. Dùng `/health`
  cho readiness probe; endpoint này chỉ trả `200` khi database, migration/schema
  bắt buộc và (với user API) vùng lưu upload đều sẵn sàng.
- `ALLOW_DEMO_PAYMENTS=true` chỉ dành cho local. Production luôn từ chối endpoint
  nạp thử; phải tích hợp cổng thanh toán và chỉ ghi có sau webhook đã xác minh.
- `DISABLE_RATE_LIMITS=true` chỉ có hiệu lực ở local để tiện phát triển; production
  luôn bật lại giới hạn yêu cầu bất kể giá trị biến môi trường.
- Upload được lưu tại `apps/user-api/uploads`, có kiểm tra chữ ký tệp và chỉ được
  phục vụ sau xác thực/quyền truy cập. Thư mục này không commit vào Git.
  Production nhiều instance cần object storage dùng chung, quét malware và CDN
  riêng tư; web và API nên nằm cùng site để cookie phiên được gửi khi tải media.
- Phiên OTP được lưu bền vững trong SQL Server dưới dạng HMAC, không lưu mã OTP
  rõ và không bị mất khi API khởi động lại. Rate limit production cũng dùng SQL
  nên hoạt động đúng khi chạy nhiều API instance; local dùng bộ nhớ để phát triển.
- Phiên đăng nhập dùng cookie `HttpOnly`; frontend không lưu JWT trong
  `localStorage`. Các thao tác ví, quà, Premium, boost, quảng cáo và payout dùng
  SQL transaction và khóa idempotency. Claim idempotency, ledger và thay đổi số
  dư được commit nguyên tử; client giữ nguyên operation key qua retry.
- API thời tiết/AI giữ secret ở backend; frontend không chứa khóa bí mật.
- Web người dùng chỉ mở một kết nối Socket.IO dùng chung cho thông báo, tin nhắn và
  bảng tin. Không tạo socket riêng trong từng trang.
- Local có thể dùng `REALTIME_MODE=single`. Production bắt buộc
  `REALTIME_MODE=redis` và `REDIS_URL=rediss://...`; adapter Redis chia sẻ room,
  presence và trạng thái cuộc gọi giữa các API instance.
- Cuộc gọi WebRTC dùng STUN và máy chủ TURN dự phòng. Khi đưa lên production, cấu
  hình `VITE_TURN_URL`, `VITE_TURN_USERNAME`, `VITE_TURN_CREDENTIAL` cho dịch vụ
  TURN riêng; không ghi thông tin TURN trực tiếp vào mã nguồn.
- Bộ biểu tượng PWA được tạo từ
  `apps/user-web/assets/pwa/app-icon-source.png`. Có thể tái tạo bằng:

  ```powershell
  powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/generate-pwa-icons.ps1 `
    -Source apps/user-web/assets/pwa/app-icon-source.png `
    -OutputDirectory apps/user-web/public
  ```

Đọc thêm: [kiến trúc](docs/ARCHITECTURE.md),
[triển khai production](docs/DEPLOYMENT.md) và
[chính sách bảo mật](docs/SECURITY.md).
