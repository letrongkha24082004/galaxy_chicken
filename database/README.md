# Database

Galaxy Chicken tương thích Microsoft SQL Server 2016 trở lên. Hệ thống nhắm mục
tiêu quảng cáo dùng các hàm JSON tích hợp của SQL Server.

## Cài mới

1. Chạy `GalaxyChicken_Complete.sql` bằng tài khoản có quyền tạo database.
2. Cấu hình `.env` cho hai API.
3. Chạy `npm run db:migrate` để áp dụng tuần tự các file migration còn thiếu.
4. Tạo admin đầu tiên bằng `npm run db:create-admin`.

Schema không tạo tài khoản hoặc mật khẩu mặc định.

## Nâng cấp database đang có

Sao lưu database trước khi chạy migration. Migration hardening dùng
`WITH CHECK`; nếu dữ liệu cũ vi phạm ràng buộc số dư, SQL Server sẽ dừng thay
vì âm thầm hợp thức hóa dữ liệu sai. Hãy đối soát các bản ghi đó trước rồi chạy
lại migration. Migration tài chính cũng tạo unique index cho mã giao dịch payout;
nếu dữ liệu cũ trùng mã, phải đối soát và sửa trước khi chạy lại.

Runner migration lấy SQL application lock để không có hai tiến trình cùng áp dụng
schema. Mỗi file đã chạy được lưu SHA-256 trong `SchemaMigrations`; không chỉnh sửa
file migration cũ sau khi phát hành. Hãy tạo file migration có số thứ tự mới.
