# Triển khai Galaxy Chicken

Tài liệu này mô tả baseline production theo mô hình một TLS load balancer đứng trước
Nginx, hai Node API độc lập và hai SPA đã build. SQL Server và Redis là dịch vụ bên
ngoài. Nginx phục vụ cả hai SPA và chuyển tiếp request cùng origin để cookie phiên,
upload riêng tư và Socket.IO hoạt động đúng.

> **Giới hạn bắt buộc phải xử lý trước khi scale:** upload hiện nằm trên filesystem
> `apps/user-api/uploads`. Cấu hình Compose chỉ chạy **một replica user API trên một
> host** với volume cục bộ. Chưa được scale ngang hoặc chạy đa vùng cho đến khi có
> object storage dùng chung, kiểm tra malware và cơ chế cấp quyền tải tương đương.

## Kiến trúc triển khai

| Thành phần | Process/container | Endpoint nội bộ | Vai trò |
|---|---|---:|---|
| Edge | Nginx | `:8080` | Hai SPA, reverse proxy, WebSocket, security headers |
| User API | Node.js | `:5000` | REST người dùng, media riêng tư, Socket.IO |
| Admin API | Node.js | `:5001` | REST quản trị và đọc media có kiểm tra quyền |
| SQL Server | Dịch vụ ngoài | `:1433` | Dữ liệu nghiệp vụ, migration, rate limit |
| Redis | Dịch vụ ngoài TLS | `rediss://` | Socket.IO adapter, presence và trạng thái cuộc gọi |

Không chạy PM2 bên trong container. Mỗi container API có đúng một process Node; nền
tảng container chịu trách nhiệm restart, log và probe. Edge phục vụ `user-web/dist`
cho host người dùng và `admin-web/dist` cho host quản trị:

- host người dùng: `/api/*`, `/uploads/*` và `/socket.io/*` đến user API;
- host quản trị: `/api/admin/*` đến admin API;
- route SPA còn lại fallback về `index.html`;
- asset hash trong `/assets/` cache một năm; HTML và service worker không cache dài.

TLS phải kết thúc ở load balancer/reverse proxy công khai phía trước edge `:8080`.
Không mở cổng HTTP `8080` trực tiếp ra Internet. HSTS chỉ an toàn sau khi cả hai host
đã hoạt động hoàn toàn qua HTTPS.

## Điều kiện phát hành

1. Node thỏa `package.json`, dependency được cài bằng `npm ci`.
2. `npm run ci` đạt hoàn toàn.
3. Image được build một lần, quét lỗ hổng và gắn tag bất biến (commit SHA hoặc digest).
4. SQL Server production là 2019+, mở TCP và có chuỗi chứng thư TLS hợp lệ.
5. Redis hỗ trợ TLS; URL bắt đầu bằng `rediss://`.
6. Có backup SQL và upload đã kiểm tra restore trước migration.
7. DNS/TLS cho hai host, log tập trung, cảnh báo probe và giới hạn tài nguyên đã sẵn sàng.

Image Linux vẫn chứa metadata dependency `msnodesqlv8` để lockfile workspace nhất
quán, nhưng bỏ qua native install script. Production **bắt buộc**
`DB_DRIVER=tedious`, `DB_ENCRYPT=true`, `DB_TRUST_CERTIFICATE=false`; không dùng
`msnodesqlv8`, named instance hoặc Windows integrated authentication.

## Cấu hình và secret

Sao chép file mẫu chỉ trên máy triển khai:

```sh
cp deploy/.env.example deploy/.env
chmod 600 deploy/.env
```

`deploy/.env` đã bị `.gitignore` loại trừ. Ở production thực tế, ưu tiên secret
manager của nền tảng thay vì file; ứng dụng hiện đọc secret từ biến môi trường.

Checklist bắt buộc:

- `USER_WEB_HOST`, `ADMIN_WEB_HOST`: hai hostname HTTPS chính xác, không có path.
- `TRUST_PROXY_HOPS`: số proxy tin cậy chính xác. Với load balancer + Nginx mẫu là
  `2`; không dùng `true`.
- `DB_*`: tài khoản ứng dụng quyền tối thiểu, TCP/TLS, không dùng tài khoản `sa`.
- `USER_JWT_SECRET`, `ADMIN_JWT_SECRET`: hai secret ngẫu nhiên khác nhau, tối thiểu
  32 ký tự; thay đổi secret sẽ đăng xuất mọi phiên tương ứng.
- `PAYOUTS_ENABLED`: mặc định `false`. Chỉ bật sau khi có quy trình chuyển tiền và
  đối soát; khi bật, hai API phải dùng cùng `FINANCIAL_DATA_KEY` base64 chứa đúng
  32 byte ngẫu nhiên. Mất key sẽ làm mất khả năng đọc dữ liệu payout đã mã hóa.
- `REDIS_URL`: TLS, credential riêng và network ACL chỉ cho user API.
- `EMAIL_*`: bắt buộc nếu mở đăng ký OTP/khôi phục mật khẩu.
- `OPENWEATHER_API_KEY`, `GEMINI_API_KEY`: cần cho thời tiết/AI; `/health` không kiểm
  tra hai tích hợp này.
- `VITE_GOOGLE_MAPS_API_KEY`: browser key, giới hạn theo hostname và API.
- `VITE_TURN_*`: cần để cuộc gọi ổn định sau NAT/firewall. Đây là giá trị được nhúng
  vào bundle trình duyệt; nên dùng credential TURN ngắn hạn hoặc giới hạn, có vòng
  quay secret.

`ALLOW_DEMO_PAYMENTS=false` và `DISABLE_RATE_LIMITS=false` được khóa trong Compose.
Nạp tiền thật vẫn chưa sẵn sàng nếu chưa có cổng thanh toán và webhook đã xác minh;
không bật lại nạp demo ở production.

Các dependency ngoài chưa được `/health` xác minh gồm email, OpenWeather, Gemini,
Google Maps, TURN, malware scanner và payment gateway. Chúng phải có smoke test và
cảnh báo riêng nếu được công bố là tính năng production.

## Build và kiểm tra cấu hình

Từ thư mục gốc repository:

```sh
npm ci
npm run ci
docker compose \
  --env-file deploy/.env \
  -f deploy/compose.production.yml \
  config
docker compose \
  --env-file deploy/.env \
  -f deploy/compose.production.yml \
  --profile migration \
  build migrate user-api admin-api edge
```

Pipeline nên truyền base image bằng digest khi build để tái lập và kiểm soát chuỗi
cung ứng, đồng thời ký/SBOM/quét cả ba image. Không build lại image giữa migration
và rollout.

## Backup trước rollout

Với SQL Server tự quản lý, tạo full backup `COPY_ONLY` ở storage mã hóa do DBA quản
lý; đường dẫn dưới đây nằm trên máy SQL Server, không phải host ứng dụng:

```sql
BACKUP DATABASE [GalaxyChicken]
TO DISK = N'/var/opt/mssql/backup/GalaxyChicken-pre-release.bak'
WITH COPY_ONLY, CHECKSUM, COMPRESSION, INIT, STATS = 10;

RESTORE VERIFYONLY
FROM DISK = N'/var/opt/mssql/backup/GalaxyChicken-pre-release.bak'
WITH CHECKSUM;
```

Với SQL Server managed, dùng snapshot/PITR của nhà cung cấp và ghi lại restore point.
Backup volume upload ở cùng cửa sổ nhất quán. Do file và metadata nằm ở hai hệ thống,
hãy dừng ghi user API trong khoảng snapshot hoặc dùng quy trình snapshot phối hợp.
Mã hóa backup, giới hạn quyền, đặt retention và diễn tập restore định kỳ. Chỉ kiểm
tra `RESTORE VERIFYONLY` chưa thay thế một lần restore thử hoàn chỉnh.

Ghi lại trước rollout:

- tag/digest image hiện tại và image mới;
- checksum/danh sách migration trong `SchemaMigrations`;
- backup/restore point SQL;
- snapshot upload và số lượng/kích thước file;
- cấu hình edge, DNS và secret version (không ghi giá trị secret).

## Migration trước rollout

Migration là forward-only, có transaction, application lock và checksum. Chạy đúng
một job bằng chính image của release, sau khi backup và trước khi đổi traffic:

```sh
docker compose \
  --env-file deploy/.env \
  -f deploy/compose.production.yml \
  --profile migration \
  run --rm migrate
```

Không chỉnh sửa file migration đã phát hành và không xóa thủ công dòng trong
`SchemaMigrations`. Nếu migration dừng do constraint/dữ liệu cũ, giữ bản ứng dụng
hiện tại, đối soát dữ liệu rồi chạy lại; không ép đánh dấu migration đã thành công.

Mọi migration cần tương thích ngược với phiên bản ứng dụng đang chạy nếu muốn rollout
không gián đoạn. Thay đổi phá vỡ schema phải dùng chu kỳ expand/migrate/contract qua
nhiều release.

## Rollout

Sau khi migration hoàn tất:

```sh
docker compose \
  --env-file deploy/.env \
  -f deploy/compose.production.yml \
  up -d --wait user-api admin-api edge

docker compose \
  --env-file deploy/.env \
  -f deploy/compose.production.yml \
  ps
```

Probe:

- `GET /health/live`: liveness, chỉ chứng minh process API còn phản hồi;
- `GET /health`: readiness, kiểm tra database/schema; user API kiểm tra thêm upload
  và hạ tầng realtime;
- `GET /edge-health`: process Nginx.

Docker healthcheck dùng `/health` để container chỉ healthy khi thật sự sẵn sàng.
Kubernetes/ECS nên dùng `/health/live` cho liveness và `/health` cho readiness/startup.
Không proxy public các endpoint nội bộ này nếu nền tảng probe có thể gọi trực tiếp.

Sau rollout, smoke test tối thiểu qua HTTPS thật:

1. mở cả hai SPA và refresh một deep link;
2. đăng nhập/đăng xuất user và admin, kiểm tra cookie `Secure`, `HttpOnly`;
3. hai tài khoản ở hai trình duyệt gửi/nhận tin nhắn realtime, reconnect sau khi ngắt mạng;
4. upload, xem media đúng quyền, thử tài khoản không có quyền;
5. OTP email, Weather/AI/Maps/TURN nếu các tính năng này được bật;
6. một giao dịch idempotent trong sandbox thanh toán, không dùng nạp demo;
7. xác nhận log có `request_id`, alert và dashboard nhận dữ liệu.

## Quan sát và cảnh báo

Nginx ghi access log JSON ra stdout; hai API ghi stdout/stderr và trả `X-Request-ID`.
Đưa log vào hệ thống tập trung, che cookie/token/body nhạy cảm và đặt retention.
Cảnh báo tối thiểu:

- readiness fail liên tiếp, restart loop;
- tỷ lệ 5xx/429, độ trễ p95/p99;
- lỗi kết nối/pool SQL, Redis disconnect;
- dung lượng volume upload và inode;
- tỷ lệ lỗi Socket.IO/reconnect;
- queue email, OTP failure;
- giao dịch/payout bất thường;
- backup hoặc restore drill thất bại.

## Rollback và xử lý sự cố

### Ứng dụng lỗi nhưng schema còn tương thích

1. Dừng đổi cấu hình và lưu log/request ID liên quan.
2. Đặt `IMAGE_TAG` về tag/digest đã ghi trước rollout.
3. Chạy lại `up -d --wait user-api admin-api edge`.
4. Xác nhận readiness và smoke test đăng nhập, media, nhắn tin.

Không chạy “down migration” tùy ý. Các migration trong repository không cung cấp
rollback tự động.

### Schema hoặc dữ liệu lỗi

1. Cô lập traffic ghi; giữ nguyên bằng chứng/log.
2. Restore backup/PITR sang database mới, không ghi đè ngay database lỗi.
3. Restore snapshot upload khớp cùng thời điểm.
4. Triển khai image cũ trỏ vào database đã restore.
5. Chạy readiness và smoke test, sau đó chuyển traffic.
6. Chỉ xóa tài nguyên lỗi sau khi đối soát và hết thời gian lưu điều tra.

### Redis lỗi

Production validation không cho fallback về realtime `single`. Giữ API unready,
khôi phục Redis TLS hoặc fail over Redis; không ép chạy nhiều replica ở mode single
vì tin nhắn/presence/cuộc gọi sẽ giao sai instance.

### Upload volume lỗi

Ngừng upload và user API, gắn lại/restore volume, xác minh quyền đọc-ghi rồi mới mở
traffic. Không tạo replica thứ hai để “chữa cháy”: filesystem cục bộ sẽ làm media
phân mảnh. Kế hoạch khắc phục dài hạn là object storage riêng tư có authorization,
malware scan và lifecycle/backup.
