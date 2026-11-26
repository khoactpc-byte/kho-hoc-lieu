# Web Trung Mỹ Tây trên Cloudflare Pages

## Tìm học sinh theo tuổi của năm học — 17/11/2026

Đã xuất bản sau xác nhận “Đẩy lên web”. Hộp Tìm kiếm có “Độ tuổi”: 6–21, Trên 21 (>=22) và Chưa xác định tuổi. Tuổi = năm bắt đầu năm học đang chọn − năm sinh hợp lệ; đổi năm học tự tính lại, phối hợp được với các điều kiện khác. Không lưu tuổi vào hồ sơ. 4 nhóm test, ESLint và build đạt; đã kiểm tra giao diện laptop/điện thoại bằng học sinh mẫu. Gói SHA-256 `8ffa4e724e3002319b1fae3485641df5e2715d865d1d27a6ecedb818151782f3`; 67/67 tệp công khai khớp, health 200, học sinh chưa đăng nhập 401. Bằng chứng: `output/student-search-age-production-verification.json`.

## Thu gọn phần đầu bảng điểm danh — 16/11/2026

Đã xuất bản sau khi người dùng yêu cầu đẩy giao diện thu gọn lên web. Panel bộ lọc mặc định đóng dưới nút “Bộ lọc/Thu gọn”; tóm tắt lựa chọn trên một dòng, hướng dẫn mở riêng, lỗi lưu luôn hiển thị ngoài panel. Giữ trạng thái lọc khi bung/thu và vẫn lọc được bằng tiêu đề cột ngày. 18 test, lint và build đạt; kiểm tra trình duyệt mẫu ở 1366×768 cho toolbar cao khoảng 49 px. Gói SHA-256 `0b99eedab1c03e5d903bf4788dd4c220a9bde0276a246191db3de67b7363772d`; 67/67 tệp công khai khớp, health 200, học sinh chưa đăng nhập 401. Bằng chứng: `output/attendance-compact-production-verification.json`.

## Lọc vắng và lọc từng cột ngày — 16/11/2026

Đã xuất bản sau yêu cầu “xong rồi đẩy lên web giúp tôi”. Có bộ lọc CP/KP/có vắng/không vắng theo kỳ hoặc từng cột ngày, kết hợp khối/lớp. Bấm tiêu đề ngày để chọn, bấm lại về cả tháng/tuần; PDF theo danh sách lọc và ghi ngày lọc, sĩ số Zalo và thống kê giữ nguyên phạm vi lớp/kỳ báo cáo. 17 test đạt, kiểm tra từng cột ngày trong tháng; lint và build đạt. Gói SHA-256 `dafd381a09bd426ff86d651d55dfa26a7e9002db67b661a8d0e8bf5748bbd6d4`; 67/67 tệp công khai khớp, health 200, học sinh chưa đăng nhập 401. Bằng chứng: `output/attendance-filter-production-verification.json`.

## Sửa tải lại khi điểm danh và duyệt nghỉ — 16/11/2026

Đã xuất bản gói SHA-256 `ebe6d2ac155d04366969598267910a94dc4db4e83a0adb79ad325ba5293d89fa` sau khi chủ tài khoản đồng ý trong chat. Chỉ làm mới danh mục bị thay đổi, tự thử lại đọc khi xung đột revision, giữ snapshot đã xác nhận trong lúc xung đột tạm thời và bỏ phát lại danh sách không đổi. 34 test đạt; lint và build đạt. Sau xuất bản, 67/67 tệp công khai khớp gói, health 200, đọc học sinh chưa đăng nhập 401. Không ghi thử học sinh thật. Bằng chứng: `output/attendance-refresh-production-verification.json`.

## API và tác vụ nền đã chuyển máy chủ — 30/10/2026

API Workers trực tiếp, xác thực Google và phiên ghi nhớ D1 đã xuất bản sau khi chủ tài khoản cho phép chuyển cấu hình vào Cloudflare Secrets. Deployment `5a9cd35c-c958-4dbf-8718-a3ed3d96fc1e`: health HTTP 200, 66/66 tệp công khai khớp gói, phiên giả và core chưa đăng nhập HTTP 401. 64 test nền, tám test sau sửa phiên không dấu, cùng 15 test liên quan sau sửa truy vấn REST/Cron đã đạt; lint, build và dry-run đạt.

Cron Worker `khl-background` phiên bản `06730734-0b34-448d-b06c-58c6673bcebb` đã triển khai với D1 và chín Secret, chạy mỗi phút, không có URL công khai. Cờ xử lý nền đã bật cho cả Worker và Pages; health báo `background: cloudflare-cron`. Năm lượt Cron sau bản sửa đều thành công. Đã gọi `disableSite` của Netlify theo phép chủ tài khoản, nhận HTTP 204; dự án cũ đang disabled và giữ deployment/cấu hình lịch cũ. Xem `BAO_CAO_BO_NETLIFY_2026-10-30.md`.

Địa chỉ dùng thật (đã đối chiếu dashboard ngày 25/10/2026): https://tthtcdtrungmytay.pages.dev/

Nhánh: `codex/cloudflare-live`. Checkout: `.worktrees/cloudflare-live`. Giữ bản Netlify `https://phocaptmt.netlify.app/` và bản thử `https://phocaptmt-thu.pages.dev/`.

## Kiến trúc và dữ liệu

Đây là giao diện đầy đủ của ứng dụng đang phát triển, không có dữ liệu mẫu hoặc bộ lưu localStorage giả của sandbox. Tài khoản và dữ liệu vẫn dùng các Firebase, Supabase, Google Drive và Apps Script hiện có; chưa nhân bản hoặc chuyển cơ sở dữ liệu. Dùng cùng dữ liệu nên thay đổi thật trên web mới cũng sẽ được thấy trên web cũ.

Cloudflare `_worker.js` xử lý API trực tiếp, không chuyển tiếp tới Netlify. Đường dẫn tương thích `/.netlify/functions/...` vẫn là yêu cầu cùng origin chạy trên Cloudflare. Phiên Google hiện có được xác thực qua Apps Script; Firestore/Supabase được truy cập ở máy chủ bằng Secret. Core hồ sơ/điểm danh/nghỉ học tiếp tục dùng D1 hiện có.

API chính và các tác vụ nền không sử dụng Netlify. Google Apps Script, Firebase/Firestore, Supabase và Drive tiếp tục dùng dữ liệu hiện có. Không bật lại dự án Netlify khi Cron Cloudflare còn đang hoạt động. Các đường dẫn tương thích và thư mục mã nguồn có tên Netlify không phải là cuộc gọi đến dịch vụ Netlify.

## Ranh giới triển khai

- Khi chuyển máy chủ, chỉ đưa cấu hình máy chủ vào Cloudflare Secrets sau xác nhận cụ thể của chủ tài khoản. Không đưa service account, khóa Supabase bí mật, mật khẩu hoặc token đăng nhập vào gói web, biến VITE hay Git. Cấu hình VITE tiếp tục chỉ chứa giá trị công khai.
- Gói `dist` có `_worker.js`, `_routes.json`, `_headers` và tài nguyên giao diện. Chỉ tải gói zip trong `.cloudflare-artifacts` lên Pages, không tải repository, `.env`, `.netlify` hoặc thư mục khóa.
- `_routes.json` chỉ gọi Worker cho `/.netlify/*` và `/.site/*`; đọc giao diện/tài nguyên tĩnh không cần đi qua Worker.
- Gateway chỉ cho phép các API đã định nghĩa, từ chối endpoint nội bộ, kiểm tra loại/kích thước yêu cầu, không chuyển tiếp cookie hoặc header job nội bộ, không cache API và không tự thử lại thao tác ghi.
- Khi yêu cầu ghi hết thời gian chờ, không suy ra rằng nó chưa được xử lý. Người dùng được nhắc giữ bản nháp và kiểm tra trạng thái trước khi thử lại.
- Không thay đổi Rules, quyền đọc hoặc mật khẩu của hệ thống cũ trong bước chuyển địa chỉ này.

## Build, kiểm tra và dự phòng

`npm run build` dùng `vite.cloudflare.config.js`, đóng gói và kiểm tra không lẫn khóa máy chủ/sandbox. Cấu hình công khai ở `.cloudflare-public-env`, không commit. `npm run preview:cloudflare` mở cổng 5185 và chạy chính gateway với các backend thật. Không dùng dữ liệu thật để kiểm tra ghi khi chưa xác định một hồ sơ dành cho kiểm thử.

`npm run test:cloudflare` kiểm tra đường chuyển tiếp, giới hạn, giữ nguyên quyền, xử lý lỗi và chống ghi lặp. Có thể chạy thêm kiểm tra hồ sơ/điểm/bài kiểm tra sẵn có bằng các backend giả của bộ test.

Trên web mới, mở `/.site/health` để kiểm tra phiên bản và kiến trúc, không đọc dữ liệu học sinh. Đây chỉ là health của giao diện/gateway, không phải bằng chứng tất cả tác vụ nghiệp vụ đã được chạy.

Giữ các deployment Pages trước để đối chiếu/quay lại khi cần. Địa chỉ Netlify cũ hiện gặp hạn mức nên không coi đó là phương án dự phòng đã hoạt động. Không có bước đổi DNS hoặc chuyển hướng bắt buộc người dùng sang địa chỉ khác.

Sau xuất bản cần đăng nhập tài khoản hiện có ở web mới, kiểm tra quyền theo vai trò và các tác vụ cần đăng nhập. Không đánh dấu lưu hồ sơ, điểm, gửi thư hoặc chấm AI thật là đã kiểm thử nếu chưa thực hiện bằng tài khoản và dữ liệu được phép.
