# Mã hóa dữ liệu payout cũ

Dữ liệu `BankName`, `BankAccount` và `AccountHolder` trong `PayoutRequests` phải
được mã hóa AES-256-GCM trước khi bật chức năng rút tiền. Cả user API và admin
API phải nhận cùng một `FINANCIAL_DATA_KEY` base64 chứa đúng 32 byte ngẫu nhiên.
Không ghi key vào repository, log, ticket hay lịch sử shell; hãy tạo và lưu key
trong secret manager có backup và kiểm soát truy cập.

## Quy trình nâng cấp an toàn

1. Sao lưu database và kiểm thử restore. Giữ `PAYOUTS_ENABLED=false` ở cả hai API.
2. Cấu hình `FINANCIAL_DATA_KEY` giống nhau cho tác vụ vận hành và cả hai API.
3. Chạy migration trước để mở rộng các cột:

   ```sh
   npm run db:migrate
   ```

4. Quét thử. Đây cũng là chế độ mặc định và không thay đổi database:

   ```sh
   npm run db:encrypt-payouts
   # tương đương:
   npm run db:encrypt-payouts -- --dry-run --batch-size=100
   ```

5. Nếu báo `partial`, dừng lại và đối soát thủ công các payout thiếu một phần
   thông tin ngân hàng. Script cố ý không tự bịa hoặc xóa dữ liệu này.
6. Trong cửa sổ bảo trì, chạy backfill:

   ```sh
   npm run db:encrypt-payouts -- --apply --batch-size=100
   ```

7. Xác minh độc lập sau khi chạy:

   ```sh
   npm run db:encrypt-payouts -- --verify-only
   ```

8. Chỉ sau khi verify thành công mới đặt `PAYOUTS_ENABLED=true` đồng thời cho
   hai API và rollout. Kiểm tra `/health` của cả hai API trước khi chuyển traffic.

`--batch-size` nhận giá trị từ 1 đến 500. Script dùng SQL application lock,
transaction theo batch và chỉ chọn các trường chưa có prefix `enc:v1:`, nên có
thể chạy lại an toàn. Nó không ghi giá trị ngân hàng hoặc key ra log. Các giá
trị đã mã hóa được giải mã thử bằng key hiện tại trước khi thay đổi dữ liệu;
key sai hoặc ciphertext hỏng sẽ làm tác vụ dừng.

Sau khi không còn plaintext, script tạo hoặc xác nhận
`CK_PayoutRequests_EncryptedBankData` ở trạng thái enabled và trusted.
Readiness của cả hai API sẽ trả `503` khi `PAYOUTS_ENABLED=true` mà còn hàng
plaintext/partial, constraint bị thiếu, disabled, untrusted hoặc sai định nghĩa.

## Xử lý sự cố

- Không thử lại bằng key khác. Xác minh secret version được cung cấp cho tác vụ.
- Nếu một batch lỗi, transaction của batch đó được rollback; sửa nguyên nhân rồi
  chạy lại `--apply`.
- Nếu mất key, dữ liệu đã mã hóa không thể khôi phục bằng ứng dụng. Khôi phục key
  từ secret backup hoặc restore database snapshot phù hợp.
- Không xóa/drop constraint để ép readiness thành công. Tìm và sửa dữ liệu gây
  lỗi, sau đó chạy lại `--verify-only`.
