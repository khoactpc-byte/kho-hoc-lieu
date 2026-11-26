# HƯỚNG DẪN CẬP NHẬT GOOGLE APPS SCRIPT

## Chờ phát hành: sửa đồng bộ hồ sơ — 17/11/2026

Đã lưu mã `2026-11-17-registration-sync-parent-v21` vào Code.gs của dự án đăng ký. Bổ sung chuyển tiếp `getParent()` ở wrapper ánh xạ cột để sửa lỗi đồng bộ `sheet.getParent is not a function`. 32 kiểm thử liên quan, cú pháp và lint đạt. Production vẫn là Google 59 / v20; bước phát hành v21 đang chờ xác nhận riêng do bộ phê duyệt tự động từ chối. Giữ deployment, URL và quyền hiện có. Xem báo cáo `BAO_CAO_SUA_DONG_BO_SHEET_2026-11-17.md` ở checkout chính.

## Đã triển khai: ghi nhớ đăng nhập — 28/10/2026

Endpoint máy chủ chính đã trả `2026-10-27-remember-login-v20`, giữ URL và quyền hiện có. Thêm describe/resume phiên thiết bị qua bridge tin cậy; xác thực lại tài khoản và phiên bản mật khẩu/phân công trước khi cấp phiên. Bản v19 trước sửa đã sao lưu. API Netlify và Cloudflare đã cập nhật; phiên thiết bị lưu riêng ở Netlify Blobs để tránh quota Firestore. Xem `BAO_CAO_SUA_GHI_NHO_DANG_NHAP_2026-10-28.md`.

## Đã triển khai: nhận xét bài ôn tập — 26/10/2026

Máy chủ chính hiện là `2026-10-26-essay-practice-v19`, **Google 55**. Có biểu điểm vẫn chấm đúng biểu điểm; bài ôn tập không có biểu điểm nhận xét A+, A, B+, B, C+, C. Nếu chưa có đáp án, AI tự giải từ đề đủ dữ kiện để đối chiếu. Không bắt học sinh chép lại đề; ghép theo số câu và báo phần chưa chắc chắn. Đã thử PDF mẫu qua Gemini thật, nhận A+ sau 1,970 giây. Xem [báo cáo nhận xét ôn tập](./BAO_CAO_NHAN_XET_ON_TAP_2026-10-26.md). Giữ nguyên URL, quyền và Script Properties.

## Đã triển khai: tải và chấm bài — 26/10/2026

Máy chủ chính hiện là `2026-10-26-essay-fast-v18`, **Google 54**, cùng deployment và quyền hiện có. Bài nhỏ gửi trực tiếp tới Gemini, bài lớn chờ Files API xử lý xong. Chấm nháp ưu tiên Flash Lite. PDF mẫu trả kết quả sau 3,327 giây; đây không phải cam kết tốc độ cho bài thật. Netlify `6adf0fff40ec5c9866ec61f3` đã cập nhật hai function essay. Xem [báo cáo tải và chấm bài](./BAO_CAO_TAI_VA_CHAM_BAI_2026-10-26.md).

## Đã triển khai: nhận đúng tên Admin — 26/10/2026

Máy chủ chính hiện là `2026-10-26-admin-login-alias-v17`, **Google 53**, trên deployment và URL hiện có. Đăng nhập chung nhận cả `admin` và tên cũ `addmin`, cùng xác thực qua mật khẩu Admin hiện có. Cả hai tên được dành riêng để không tạo nhầm tài khoản giáo viên. Không thay mật khẩu hoặc Script Properties. Đã thử đăng nhập bằng tài khoản chủ dự án cung cấp trên cả local và production, đều vào được trang quản trị. Bản này chỉ cập nhật Apps Script; frontend Cloudflare vẫn là bản `c3982caa` đã xuất bản. Gói nguồn và bản v16 trước sửa nằm trong `apps-script/ban-trien-khai-2026-10-26-dang-nhap-admin/`.

## Đã triển khai: tạo câu hỏi nhanh — 25/10/2026

Theo yêu cầu trực tiếp của chủ dự án, đã triển khai `2026-10-25-quiz-fast-v16` thành **Google 52**, giữ deployment và URL cũ. GET `/exec` đã trả đúng phiên bản v16. Chế độ ôn tập nhanh ưu tiên Flash Lite và giảm mức suy nghĩ; khi Gemini trả 503 thì chuyển model thay vì thử tiếp nhiều key trên model quá tải. Gói v16 ở `apps-script/ban-trien-khai-2026-10-25-tao-cau-hoi-nhanh/may-chu-chinh/Code.gs`, kèm bản v15 trước sửa trong thư mục `truoc-sua`. Không đổi quyền, Script Properties, Sheet, Drive hoặc dự án đăng ký. Xem [báo cáo tạo câu hỏi nhanh](./BAO_CAO_TAO_CAU_HOI_NHANH_2026-10-25.md).

Hệ thống hiện có **2 dự án Google Apps Script đang sử dụng**. Không dán tất cả file vào chung một dự án.

Theo lựa chọn bảo mật ngày 05/10/2026, hai bộ mã nguồn trong `apps-script/` và các tệp `.gs` được giữ riêng trên máy, không đưa nội dung lên GitHub. File `up-github.bat` đã được chỉnh để loại chúng khỏi các lần cập nhật; cần tự sao lưu bộ mã này và cập nhật trực tiếp trên Google Apps Script. Các bản mã từng đưa lên GitHub trước đó vẫn còn trong lịch sử Git; lượt chỉnh này không viết lại lịch sử.

## Đã triển khai: xem và chấm bài tự luận — 25/10/2026

Nguồn local `apps-script/code_hoclieu.gs` hiện là `2026-10-25-essay-annotations-v15`, bổ sung đọc ảnh/PDF bài nộp theo phần qua bridge có kiểm tra quyền. Bản đóng gói ở `apps-script/ban-trien-khai-2026-10-25-cham-tu-luan/may-chu-chinh/Code.gs`. Sau xác nhận rõ của chủ dự án, đã triển khai **v15 / Google 51**, giữ URL hiện có; GET `/exec` đã trả đúng mã mới. Bản trước là v14 / Google 50.

Chức năng chấm trực tiếp cần cập nhật Apps Script chính, backend Netlify và frontend Cloudflare theo thứ tự trong [báo cáo thẻ Học sinh](./BAO_CAO_CHAM_BAI_HOC_SINH_2026-10-25.md). Không cần sửa Apps Script đăng ký, thêm key hoặc đổi URL/Sheet/Drive. V15 giữ chức năng đăng nhập chung v14.

Function `essay-work` của backend Netlify cũng đã cập nhật tại deployment `6add03b35eff6bba406e1412`, giữ nguyên 56 file web, 11 function còn lại và hai lịch chạy hiện có. Đã mở thành công bài ảnh thật từ giao diện localhost qua backend mới. Chưa phát hành các thay đổi giao diện mới lên Cloudflare/GitHub trong lượt triển khai máy chủ này. Bản sao và metadata để phục hồi nằm tại `.test-tools/essay-deployment-20261025/` (ngoài Git).

## Cập nhật đăng nhập chung — 25/10/2026

Trước cập nhật, endpoint máy chủ chính chạy `2026-10-24-weekly-essay-v13`. Giao diện đăng nhập chung gọi `loginAccount`, chỉ có trong bản nguồn mới `2026-10-24-unified-login-v14`. Lỗi “không đúng action hoặc thiếu base64” hoặc “chưa hỗ trợ thao tác xuất” khi đăng nhập là do thiếu chức năng này ở **Apps Script máy chủ chính**.

Sau khi được chủ dự án đồng ý, đã triển khai **phiên bản Google 50** ngày 25/10/2026, giữ nguyên deployment và URL. Endpoint thật trả `2026-10-24-unified-login-v14`; đã thử lại bằng thông tin tài khoản người dùng nhập sẵn trên local và vào được giao diện giáo viên. Bản trước là Google 49 / v13; mã và thông tin khôi phục nằm ở `.test-tools/apps-script-before-login-v14-20261025/` (ngoài Git).

1. Lấy toàn bộ nội dung `apps-script/code_hoclieu.gs` (hoặc bản đóng gói giống hệt ở `apps-script/ban-trien-khai-2026-10-25-dang-nhap/may-chu-chinh/Code.gs`) thay vào `Code.gs` của máy chủ chính. Không dùng bản đóng gói Gemini ngày 19/10 vì bản đó chưa có đăng nhập chung.
2. Giữ Script Properties, ID Sheet/Drive và URL hiện tại. Chọn **Deploy → Manage deployments → Edit → New version → Deploy**, dùng tài khoản sở hữu như deployment đang có.
3. Mở lại URL `/exec` của máy chủ chính; phải thấy `2026-10-24-unified-login-v14`, rồi thử đăng nhập bằng tài khoản đã được cấp. Chỉ lưu mã mà không triển khai phiên bản mới sẽ chưa sửa được lỗi.

Riêng lỗi đăng nhập chung này và chức năng in lại học bạ năm cũ không yêu cầu sửa Apps Script đăng ký học sinh. Mã `.gs` tiếp tục chỉ giữ riêng trên máy. Cập nhật GitHub hoặc website không tự cập nhật Apps Script. Website Cloudflare đã được cập nhật qua GitHub Actions, run `40116806908` thành công; xem `GITHUB_CLOUDFLARE.md`. Không phát hành các thay đổi ứng dụng hoặc backend Netlify trong lượt này.

## Cập nhật Gemini ngày 19/10/2026

Máy chủ chính đã triển khai **phiên bản Google 48**, mã `2026-10-19-gemini-3-8-v12`, trên deployment và URL hiện có. Theo yêu cầu mới, dùng **Gemini 3.8 Flash đầu tiên, bỏ hẳn Gemini 4 Argon khỏi danh sách thử** ở cả client và server. Giữ cơ chế dự phòng key và model cũ. Dự án đăng ký vẫn dùng phiên bản 55 / `2026-10-14-script-review-v15`.

Gemini ưu tiên model mới, thử key đúng môn → key chung → key môn khác còn khả dụng trước khi lùi model; giữ trạng thái bật/tắt và giới hạn lượt/ngày. Key trùng chỉ thử một lần. Model nội dung và model tạo ảnh có danh sách riêng. Các lỗi quota/không có model được tạm ghi nhớ để tránh thử lặp, rồi tự thử lại khi hết thời gian chờ. Không lưu model dự phòng cũ làm ưu tiên cho lần sau.

Bộ mã hiện tại nằm ở `apps-script/code_hoclieu.gs`; bản đóng gói ở `apps-script/ban-trien-khai-2026-10-19-gemini/`. Xem [báo cáo đáp án và Gemini](./BAO_CAO_DAP_AN_VA_GEMINI_2026-10-19.md) về key thực tế, kết quả kiểm tra và giới hạn xác nhận. Mã Apps Script tiếp tục được giữ riêng ngoài Git. Giao diện đáp án đã sửa trên local; chưa phát hành frontend lên Netlify trong lượt này.

## Bản mã nguồn rà soát ngày 14/10/2026

| Dự án | Phiên bản đã triển khai | Phiên bản Google |
| --- | --- | --- |
| Máy chủ chính | `2026-10-14-script-review-v10` | 46 |
| Đăng ký học sinh | `2026-10-14-script-review-v15` | 55 |

Đã cập nhật cả hai Web App ngày 14/10/2026, giữ URL, ID Sheet/Drive và Script Properties đang dùng. Endpoint máy chủ chính trả đúng v10; endpoint đăng ký trả v15, `publicApiVersion: 1`, năm `2026-2027`. Đã sao lưu source trên Google trước khi thay vào `.test-tools/apps-script-google-before-deploy-20261014/`, kèm phiên bản cũ để khôi phục (máy chủ chính 45, đăng ký 54). Frontend được phát hành qua nhánh `main` của GitHub, Netlify tự build và publish tại `https://phocaptmt.netlify.app`.

### Bộ cập nhật tổng hợp sau rà soát — 14/10/2026

Bộ file sẵn để dán nằm trong `apps-script/ban-trien-khai-2026-10-14/`:

| Dự án hiện có | File cần thay/thêm |
| --- | --- |
| Máy chủ chính | `may-chu-chinh/Code.gs` |
| Đăng ký học sinh | `dang-ky-hoc-sinh/Code.gs`, `PublicRegistration.gs`, `Index.html`, `appsscript.json` |

Mỗi dự án chỉ **Deploy một phiên bản mới** sau khi cập nhật đủ các file trong dòng tương ứng. Giữ deployment và URL `/exec` hiện có, tài khoản chạy, Script Properties, Spreadsheet ID và Folder ID. Không dán `code_chambai.gs` vào máy chủ chính; không include `Javascript.html` cũ vào `Index.html` đang tự chứa JavaScript. Có thể giữ các tệp HTML cũ trong dự án nếu chúng không được include.

Bản tổng hợp giữ các sửa đăng ký/năm học tối qua và chức năng duyệt ảnh/dọn file cũ. Đồng thời thống nhất kiểm tra form dự phòng với API mới; chống gửi trùng khi mất phản hồi; dọn tệp của lượt chưa ghi Sheet; ghi văn bản giống công thức dưới dạng chữ; giảm lượt đọc Sheet khi nâng lớp; khóa và flush các thao tác ghi; sửa các vòng thử lại AI và bộ đếm dùng theo ngày. Sheet `key gemini` có cột đếm sử dụng sẽ tự thêm `Ngày thống kê`, giữ số đếm trong ngày nâng cấp và đặt lại khi sang ngày mới theo múi giờ dự án.

Chi tiết phát hiện, kiểm thử và giới hạn xác nhận có trong [báo cáo rà soát](./BAO_CAO_RA_SOAT_APPS_SCRIPT_2026-10-14.md). Bộ file đóng gói và bản sao trước rà soát nằm ngoài Git theo quy định giữ Apps Script trên máy.

### Duyệt ảnh mới và dọn file cũ — 14/10/2026

Trong **Học sinh → Yêu cầu sửa**, cả nút duyệt từng dòng, **Đồng ý yêu cầu này** và **Đồng ý tất cả yêu cầu** đều tự dọn file Drive cũ khi duyệt ảnh/giấy tờ mới thay thế. Một yêu cầu có nhiều loại giấy tờ được dọn cùng lượt; dòng có file thay thế hiển thị **Tự dọn file cũ**. Chỉ chuyển file vào thùng rác Drive sau khi hồ sơ và Google Sheet lưu thành công; không xóa vĩnh viễn. Thêm trang mà vẫn giữ file cũ, chỉ xóa liên kết hoặc sửa thông tin chữ không tự dọn file. Các file còn được hồ sơ năm khác, hồ sơ lưu trữ, yêu cầu đang chờ hoặc dòng Sheet sử dụng được giữ lại. Chỉ dọn ảnh/PDF trong thư mục ảnh hồ sơ và thư mục đăng ký hiện có. Thay đổi áp dụng cho các lượt duyệt mới, không quét dọn lại các lượt đã duyệt trước đó.

Nếu mạng, quyền Drive hoặc phiên bản máy chủ chưa sẵn sàng, yêu cầu dọn được lưu cùng giao dịch duyệt trong `student_file_cleanup_jobs`. Mục **File cũ chờ dọn → Thử dọn lại** vẫn có sau khi tải lại trang; ảnh mới không bị mất và thao tác duyệt không cần làm lại. Apps Script đăng ký đối chiếu mã học sinh, phiên bản đồng bộ và liên kết mới dưới cùng khóa với thao tác ghi Sheet trước khi dọn. File đã ở thùng rác được coi là hoàn tất khi thử lại.

**Cần triển khai cả hai Apps Script:** cập nhật `apps-script/code_hoclieu.gs` ở máy chủ chính và `apps-script/dang-ky-hoc-sinh/code_dangky.gs` ở dự án đăng ký, giữ `PublicRegistration.gs` và các file hiện có. Deploy phiên bản mới của hai deployment hiện tại, rồi cập nhật website. Kiểm tra phiên bản tương ứng là `2026-10-14-script-review-v10` và `2026-10-14-script-review-v15`. Đẩy mã website lên hosting không tự cập nhật các file `.gs` đang được giữ riêng trên máy.

### Form đăng ký tích hợp trong web — 14/10/2026

Form mới ở `/#/dang-ky`, mở bằng nút **Đăng ký mới** trên màn hình đăng nhập. Giao diện được chia theo bước, tự lấy năm đăng ký từ admin, đặt lớp cạnh cơ sở và số điện thoại trong thông tin học sinh. Mã giao diện, kiểm tra dữ liệu, danh mục địa chỉ và kết nối được tách trong `src/features/registration/`.

**Cập nhật dự án đăng ký trước khi phát hành frontend:** thay `Code.gs` bằng `apps-script/dang-ky-hoc-sinh/code_dangky.gs`; thêm file script **PublicRegistration** từ `apps-script/dang-ky-hoc-sinh/PublicRegistration.gs`; cập nhật `Index.html` cùng thư mục cho form dự phòng. Triển khai phiên bản mới của deployment hiện tại. `/exec?action=version` phải trả `2026-10-14-script-review-v15`, cấu hình đăng ký phải có `publicApiVersion: 1`. Riêng lượt nâng cấp form không cần sửa dự án máy chủ chính; chức năng dọn file cũ cần cập nhật cả hai dự án theo mục phía trên.

Luồng tiếp nhận/duyệt/đồng bộ và các cột hồ sơ cũ được giữ. Hai cột kỹ thuật chống gửi trùng được tự thêm sau các cột hiện có khi nhận hồ sơ đầu tiên. Backup web giữ nguyên phạm vi hiện tại; chưa bao gồm toàn bộ Sheet đăng ký hay bản gốc tệp Drive. Xem [hướng dẫn cấu trúc, dữ liệu và triển khai form](./src/features/registration/README.md).

### Các bản sửa đồng bộ trước đây

Lượt rà soát ngày 13/10 sửa chiều đồng bộ học sinh: giữ `TNTHCS` và năm tốt nghiệp, xóa khối hiện tại của học sinh tốt nghiệp; giữ trạng thái bỏ học khi nhập Sheet lên web và chặn lượt đồng bộ cũ tự mở lại hồ sơ. Trước khi ghi nhóm nâng lớp, Script đọc lại cột `Năm bỏ học` của tất cả học sinh trong nhóm; có học sinh bỏ học thì dừng nhóm để admin đồng bộ và xem lại. Các lớp của năm trước được giữ. Hạnh kiểm chỉ được tính khi đủ điểm cả năm và dữ liệu điểm danh đúng năm đã tải xong; không có bản ghi vắng mặt được tính là 0 ngày vắng.

Để áp dụng lượt sửa này, thay `Code.gs` của **dự án đăng ký** bằng `apps-script/dang-ky-hoc-sinh/code_dangky.gs`, chọn **Deploy → Manage deployments → Edit → New version → Deploy**, rồi cập nhật website. Đây là dự án riêng với máy chủ chính. Mã Apps Script không được đưa lên GitHub; đẩy website lên hosting sẽ không tự cập nhật Script. Nếu hai Web App chưa được cập nhật các lượt sửa trước, cập nhật cả hai theo thứ tự nêu trên. Các sửa này đã có trong bản tổng hợp ở đầu tài liệu; không cần triển khai riêng phiên bản lịch sử.

Bản `dropout-year-repair-v11` cho phép một lượt sửa năm có dấu vết đối với hồ sơ bỏ học bị ghi nhầm sang năm kế tiếp: chỉ khi job Firebase nêu rõ hồ sơ/năm sai, dòng Sheet hiện vẫn có đúng `Năm bỏ học` và `Năm học hiện tại` của năm sai, Script mới cho ghi lùi về năm đúng. Sau khi sửa, checkpoint năm sai trong `STUDENT_SYNC_STATE` được retire. Dòng Sheet được cập nhật tại chỗ, giữ lớp lịch sử của năm đúng (ví dụ `2025-2026 = 8A`) nhưng vẫn để khối/lớp hiện tại trống vì học sinh đã bỏ học.

Bản `sheet-roster-v10` ưu tiên lớp trong cột năm được yêu cầu (ví dụ `2026-2027`) thay cho lớp trong phần tóm tắt đang trỏ sang năm khác. Website có **Tiện ích → Dữ liệu Web ↔ Sheet → Chỉ đối chiếu Web ↔ Sheet**; bảng thống kê cũng có nút **Đối chiếu với Sheet**. Bảng hiện số dòng từng lớp, tên/dòng Sheet của hồ sơ thiếu, khác lớp và nghi trùng. Tích chọn rồi áp dụng để thêm hồ sơ hoặc đổi lớp theo cột năm đã đối chiếu. Việc đọc bảng không tự nâng lớp hoặc xóa hồ sơ. **Tiện ích → Kiểm tra học sinh nghi trùng** liệt kê riêng nhóm trùng trên web và trên Sheet theo họ tên/ngày sinh, mã định danh hoặc mã học sinh trong cùng năm.

Website cũng phân biệt **năm nhập học trên Sheet** với **năm hồ sơ đang lưu trên web**. Hồ sơ web nằm trước năm nhập học được báo **Sai năm hồ sơ web**, không tự nối thành lịch sử học năm trước. Tích chọn để sửa chính hồ sơ đó, giữ ID/mã học sinh và bỏ liên kết/lịch sử lớp trước năm nhập học. Phần kiểm tra và sửa năm này chỉ thay mã website, không yêu cầu triển khai lại Script nếu đã dùng `sheet-roster-v10`.

Bản review-v8 khóa các thao tác xóa/gửi lại thư theo ID để tránh lệch dòng khi có người khác thao tác đồng thời. Gửi lại thư đọc trạng thái mới nhất và ghi theo lô; xóa hàng loạt báo số mục đã hoàn tất nếu bị gián đoạn. Frontend mới giữ nháp điểm khi đóng/mở trong cùng phiên, chặn ngày không tồn tại, chờ thư viện toán tải xong và đọc thống kê riêng, không tạo bản sao lưu khi chỉ mở màn hình.

Nếu đang dùng xác thực theo vai trò mới (`VITE_SCOPED_AUTH_ENABLED=true`), cần triển khai cả Netlify Functions để có action `system/readSummary`, cùng với frontend. Không tự bật thêm các cờ chấm bài/bảo trì chỉ để lấy thống kê. Quy trình chuyển nhánh có kiểm chứng vẫn theo tài liệu triển khai bên dưới.

Danh sách hồ sơ chờ duyệt và học sinh trên Sheet giờ được frontend đọc bằng **POST có phiên Admin**, qua action `registrationAdminAction` của máy chủ chính. Endpoint đăng ký từ chối GET/JSONP cho `listPending`, `listStudents` và các thao tác quản trị. Không sửa lại thành GET hoặc đưa phiên Admin vào URL để chữa lỗi tương thích. Nếu chỉ cập nhật frontend mà chưa triển khai cả hai Apps Script, các danh sách này có thể không mở được.

Mở URL `/exec` của máy chủ chính để xem chuỗi phiên bản; ở dự án đăng ký, mở `/exec?action=version`. Hai thao tác kiểm tra này không cần gửi mật khẩu hoặc token. Sau triển khai, đăng nhập Admin rồi kiểm tra đọc hồ sơ chờ duyệt, đọc danh sách Sheet, đồng bộ năm học, hộp thư, tải tệp và sao lưu trên dữ liệu thử.

Cấu hình bridge, quyền mới, chuyển dữ liệu cũ, sao lưu/phục hồi và nghiệm thu nằm trong [hướng dẫn triển khai mới](./TRIEN_KHAI_DINH_DANH_DIEM_VA_AN_TOAN_DU_LIEU.md).

## 1. Dự án máy chủ chính

Tên nên đặt trên Google Apps Script:

`KHO HỌC LIỆU - MÁY CHỦ CHÍNH`

Web App hiện tại:

`https://script.google.com/macros/s/AKfycbx1cWQpyyoT2adUZIJja40d5rXtlNwaa1PqYiUJndB79SX0Rq2Mt8CBEs53EiBC8HhhRg/exec`

| Trên Google Apps Script | File lấy trong máy |
| --- | --- |
| `Code.gs` | `apps-script/code_hoclieu.gs` |

File này xử lý:

- Đăng nhập Admin, Giáo viên và Trần Hưng Đạo.
- Gemini, chấm bài và tải file.
- Xuất PDF, Google Sheet.
- Hộp thư học sinh.
- Sao lưu, khôi phục và nhật ký hoạt động.

Script Properties cần có:

- `APP_CLIENT_TOKEN`: phải giống `APPS_SCRIPT_CLIENT_TOKEN` trong `src/utils/helpers.js`.
- `APP_REGISTRATION_WEB_APP_URL`: URL `/exec` của **dự án đăng ký học sinh** ở mục 2; máy chủ chính cần thuộc tính này để đọc/đồng bộ dữ liệu Sheet.
- `APP_ADMIN_PASSWORD`: mật khẩu Admin.
- `APP_THD_PASSWORD`: mật khẩu Trần Hưng Đạo.
- `APP_GEMINI_API_KEY`: không bắt buộc nếu đang dùng danh sách key trong sheet `key gemini`.
- `APP_IDENTITY_BRIDGE_TOKEN`: bí mật riêng, khớp giá trị `IDENTITY_BRIDGE_TOKEN` phía Netlify cho API mới.
- `APP_TEACHER_PASSWORD_PEPPER`: hệ thống tự tạo khi khởi tạo tài khoản giáo viên; không nhập tay, không xóa.

Tài khoản giáo viên được quản lý trong tab `TEACHER_ACCOUNTS` của spreadsheet dữ liệu chính; tab tự tạo khi Admin mở danh sách tài khoản lần đầu. Mật khẩu được băm trước khi lưu. Hãy giới hạn người có quyền chỉnh sửa spreadsheet này ở nhóm quản trị cần thiết.

Sau khi triển khai phiên bản mới của máy chủ chính, vào Admin → Quản lý mật khẩu → Tạo tài khoản giáo viên để nhập họ tên, mật khẩu, cơ sở, khối và môn. Tên đăng nhập được tự lấy từ tên cuối không dấu (ví dụ “Phạm Anh Khoa” → `khoa`); có thể sửa nếu tên đó đã được dùng. Hệ thống hỗ trợ khối 1–9 và môn “Chủ nhiệm”. Giáo viên đăng nhập bằng tên đăng nhập/mật khẩu riêng; mật khẩu dùng chung cũ không còn dùng để vào vai trò giáo viên.

Sau khi xác nhận đăng nhập giáo viên mới hoạt động, có thể xóa hai Script Properties cũ `APP_TEACHER_PASSWORD` và `APP_TEACHER_PASSWORD_ENABLED`; phiên bản mới không còn đọc chúng.

Các tệp/bài mới được gắn mã cơ sở. Nội dung cũ không có mã cơ sở được giữ ở cơ sở Nguyễn An Ninh để tương thích; nội dung của Trần Quang Khải cần được gắn mã `TQK` trước khi hiển thị cho học sinh cơ sở đó.

Không nhập mật khẩu trực tiếp vào `Code.gs`.

## 2. Dự án đăng ký và dữ liệu học sinh

Tên nên đặt trên Google Apps Script:

`ĐĂNG KÝ HỌC SINH - DỮ LIỆU SHEET`

Web App hiện tại:

`https://script.google.com/macros/s/AKfycby6e5ya2k105Oe7i65k9viysIZbHKOF-9CosueiNy1GvnHJbVw1lHB_0eezSxO91ls/exec`

| Trên Google Apps Script | File lấy trong máy |
| --- | --- |
| `Code.gs` | `apps-script/dang-ky-hoc-sinh/code_dangky.gs` |
| `Index.html` | `apps-script/dang-ky-hoc-sinh/Index.html` |

File này xử lý:

- Form đăng ký học sinh.
- Danh sách đăng ký chờ duyệt.
- Đồng bộ Firebase với sheet `Data`.
- Danh mục tỉnh, huyện, xã.
- Hồ sơ và ảnh học sinh.
- Cơ sở đăng ký học và hậu tố lớp (`Nguyễn An Ninh` = `A`, `Trần Quang Khải` = `B`).
- Chặn năm đăng ký nhỏ hơn năm học hiện tại.
- Các cột `Lớp hiện tại`, `Năm học hiện tại` và `Khối hiện tại`.

Khi cập nhật form đăng ký, cần thay cả `Code.gs` bằng `code_dangky.gs` và `Index.html` bằng file cùng tên trong máy, sau đó triển khai phiên bản mới.

Danh mục địa chỉ được tối ưu trong bản location-cache-v7: đọc Sheet và lập chỉ mục khi chưa có cache, giữ cache máy chủ tối đa 6 giờ, chia dữ liệu thành mảnh nhỏ; mỗi tỉnh tải huyện và xã cùng một lượt. Đổi huyện sau đó chỉ lọc trên trình duyệt. Nơi sinh, nơi đăng ký khai sinh và quê quán dùng chung dữ liệu của tỉnh; địa chỉ hiện tại/hộ khẩu cũng dùng chung cache. Trình duyệt lưu danh mục công khai đã dùng trong 1 giờ, vẫn hỏi lại phiên bản danh mục khi mở form. Lỗi tải có nút thử lại, phản hồi cũ không đổi lựa chọn mới.

Bản Index.html đã sửa lỗi hai bảng gợi ý chồng nhau ở ba ô tỉnh nơi sinh, đăng ký khai sinh và quê quán: mỗi ô chỉ dùng bảng gợi ý riêng, tìm không dấu được, chọn bằng chuột/chạm hoặc phím ↑ ↓ và Enter; Escape đóng danh sách. Chuyển ô sẽ đóng danh sách cũ. Cần cập nhật và triển khai Index.html mới để áp dụng sửa giao diện này; các sửa danh mục trước đây tiếp tục có trong bản `2026-10-13-student-sync-v9`.

### Khi chọn tỉnh báo thiếu quyền `SpreadsheetApp.openById`

Đây là quyền của **bản Web App đăng ký đang chạy**, không phải lỗi danh sách tỉnh/huyện hay tốc độ tải. Nút “Thử lại” chỉ có tác dụng sau khi sửa quyền. Làm trên đúng dự án **ĐĂNG KÝ HỌC SINH - DỮ LIỆU SHEET** bằng tài khoản sở hữu bản triển khai:

1. Mở spreadsheet có ID trong hằng `SPREADSHEET_ID` ở `code_dangky.gs`; xác nhận tài khoản này xem được các tab `Data`, `Provinces`, `Communes` và `tinhhuyenxa`.
2. Trong Apps Script, vào **Project Settings**, bật **Show "appsscript.json" manifest file in editor**. Nếu manifest của dự án đã có `oauthScopes`, bảo đảm có `https://www.googleapis.com/auth/spreadsheets`. File [`appsscript.json`](./apps-script/dang-ky-hoc-sinh/appsscript.json) trong máy là mẫu đầy đủ cho mã đăng ký hiện tại. Giữ lại các cấu hình riêng khác của dự án khi chỉnh manifest.
3. Lưu dự án, chọn hàm **`capQuyenMotLan_`** trong thanh chọn hàm của trình sửa Apps Script, nhấn **Run** và chấp thuận các quyền Google được hỏi, gồm Google Sheets. **Execution log** phải hiển thị “Đã cấp đủ quyền: Sheet, Drive, Google Docs.” Nếu vẫn báo thiếu quyền, kiểm tra tài khoản Google đang dùng, quyền truy cập spreadsheet và `oauthScopes` trong dự án thực tế.
4. Vào **Deploy → Manage deployments → Edit** bản triển khai Web App đăng ký hiện tại. Chọn **Execute as: Me** (tài khoản đã cấp quyền ở bước 3), giữ phạm vi người được truy cập phù hợp với biểu mẫu, chọn **New version** rồi **Deploy**. Nếu để **User accessing the web app**, mỗi người mở form sẽ cần cấp quyền và có quyền đọc spreadsheet; cách đó không phù hợp với form học sinh này.
5. Mở lại URL `/exec` của **bản triển khai vừa cập nhật** và thử chọn tỉnh → huyện → xã. Nếu vừa thay mã nguồn hoặc manifest, không dùng URL `/dev` để kết luận bản `/exec` đã sửa.

Không đưa spreadsheet sang chế độ công khai, không chia sẻ quyền chỉnh sửa Sheet cho học sinh để né lỗi cấp quyền.

Sheet `Provinces`, `Communes` và `tinhhuyenxa` vẫn là nguồn danh mục; không tự thay đổi địa giới hoặc tên địa phương. Khi sửa danh mục và cần áp dụng ngay, đổi Script Property `LOCATION_DIRECTORY_VERSION` sang giá trị mới (ví dụ từ `1` sang `2`), rồi tải lại biểu mẫu. Không cần triển khai lại chỉ để đổi property này. Nếu không đổi property, cache sẽ được đọc lại khi hết hạn hoặc bị Google thu hồi. Cách chia mảnh tuân theo [giới hạn CacheService của Google](https://developers.google.com/apps-script/reference/cache/cache); cache lỗi hoặc thiếu mảnh sẽ đọc lại Sheet.

Trong dự án đăng ký, tạo Script Property:

- `CURRENT_SCHOOL_YEAR`: năm học hiện tại, ví dụ `2025-2026`.
- `APP_MAIN_WEB_APP_URL`: URL Web App của **máy chủ chính** nêu ở mục 1.
- `APP_CLIENT_TOKEN`: cùng giá trị `APP_CLIENT_TOKEN` đang cấu hình ở máy chủ chính và frontend.

Mã đăng ký dùng hai property này để hỏi máy chủ chính xác thực phiên Admin trước khi đọc danh sách học sinh hoặc ghi/xóa dữ liệu. Manifest dự án đăng ký cũng cần scope `script.external_request`; sau khi cập nhật mã/manifest, hãy cấp quyền UrlFetchApp nếu Google yêu cầu rồi mới triển khai bản mới. Form đăng ký công khai và danh mục địa chỉ vẫn hoạt động không cần phiên Admin.

Nếu chưa tạo `CURRENT_SCHOOL_YEAR`, form dùng giá trị dự phòng `2025-2026`. Máy chủ vẫn kiểm tra lại năm học khi nhận hồ sơ, nên không thể lách bằng cách sửa dữ liệu trên trình duyệt.

### Đã vào Admin nhưng báo “Chưa cấu hình APP_REGISTRATION_WEB_APP_URL”

Trong **dự án máy chủ chính**, vào Project Settings → Script Properties → Edit script properties → Add script property, nhập (nếu chưa có thuộc tính nào, chọn Add script property trực tiếp):

- Property: `APP_REGISTRATION_WEB_APP_URL`.
- Value: `https://script.google.com/macros/s/AKfycby6e5ya2k105Oe7i65k9viysIZbHKOF-9CosueiNy1GvnHJbVw1lHB_0eezSxO91ls/exec`.

Lưu thuộc tính rồi tải lại danh sách trên website. Mã đọc Script Properties trong từng yêu cầu nên thay giá trị này không cần tạo phiên bản mã mới.

Đối chiếu kết nối hai chiều: máy chủ chính dùng `APP_REGISTRATION_WEB_APP_URL` trỏ sang đăng ký; dự án đăng ký dùng `APP_MAIN_WEB_APP_URL` trỏ về máy chủ chính và `APP_CLIENT_TOKEN` trùng máy chủ chính. Dùng URL `/exec` hiện hành, không thêm query `?action=version` vào thuộc tính.

### Báo “Chưa cấu hình xác thực giữa hai Apps Script”

Thông báo này xuất phát từ **dự án đăng ký học sinh** khi `APP_MAIN_WEB_APP_URL` hoặc `APP_CLIENT_TOKEN` trống. Trong Project Settings → Script Properties của dự án đăng ký, thêm hoặc sửa cả hai:

- `APP_MAIN_WEB_APP_URL`: `https://script.google.com/macros/s/AKfycbx1cWQpyyoT2adUZIJja40d5rXtlNwaa1PqYiUJndB79SX0Rq2Mt8CBEs53EiBC8HhhRg/exec`.
- `APP_CLIENT_TOKEN`: sao chép giá trị từ cùng thuộc tính trong dự án máy chủ chính. Frontend hiện dùng `NGUYENANNINH_KHOA_2026`; cả ba nơi phải trùng nhau. Đây là mã nhận diện ứng dụng công khai, không phải mật khẩu Admin hay token phiên đăng nhập.

Lưu thuộc tính rồi tải lại website. Không cần triển khai phiên bản mã mới nếu chỉ thay Script Properties. Nếu sau đó báo không xác thực được phiên, kiểm tra URL máy chủ chính, quyền `script.external_request` và cấp quyền UrlFetchApp theo mục trên.

Cấu trúc cố định mà mã đang đọc trong sheet `Data` là:

- `AN:AW`: thông tin nơi sinh, đăng ký khai sinh và quê quán.
- `AX`: `Ma hoc sinh`.
- `AY:BD`: khối/lớp/năm hiện tại, cơ sở, mã cơ sở và hậu tố lớp.
- `BE` trở đi: các cột lịch sử năm học, ví dụ `2025-2026`, `2026-2027`.

Khi chuyển năm học trên website, mã sẽ ghi lớp cũ vào cột năm cũ và lớp mới vào cột năm mới. Không cần tự di chuyển các cột lịch sử; nếu thêm năm mới, mã sẽ tự tạo cột ở cuối.

### Nút Đồng ý / Từ chối hồ sơ đăng ký

Website đã bổ sung cột **Duyệt hồ sơ** cố định bên phải, vẫn hiện khi xem chỉ ảnh. **Đồng ý** tạo hồ sơ học sinh trong database, đồng bộ Sheet rồi đánh dấu đăng ký đã xử lý. **Từ chối** hỏi xác nhận, xóa hàng đăng ký trong Sheet bằng endpoint đã có và chỉ gỡ dòng khỏi giao diện khi máy chủ báo thành công. Hồ sơ trùng phải đối chiếu trước khi đồng ý; vẫn có thể từ chối.

Thay đổi nút duyệt chỉ cần cập nhật website (có thể dùng `up-github.bat`); không cần thay mã hai dự án Apps Script nếu đang dùng các bản nêu trong hướng dẫn này. Hai dự án Apps Script tiếp tục chỉ lưu trong máy, không được uploader đẩy lên GitHub.

## 3. Các file không cần dán

| File | Trạng thái |
| --- | --- |
| `apps-script/code_chambai.gs` | Bản máy chủ cũ; chức năng đã nằm trong `code_hoclieu.gs`. |
| `scripts/gemini-key-router.gs` | Đã được gộp vào `code_hoclieu.gs`. |
| `apps-script/dang-ky-hoc-sinh/Javascript.html` | Bản tách cũ; JavaScript hiện đã nằm trong `Index.html`. |
| `apps-script/dang-ky-hoc-sinh/Stylesheet.html` | Bản tách cũ; CSS hiện đã nằm trong `Index.html`. |
| `apps-script/dang-ky-hoc-sinh/appsscript.json` | Chỉ dùng khi sửa manifest bằng công cụ nâng cao; bình thường không cần dán. |

Không dán các file này vào `Code.gs`, vì có thể trùng tên hàm và làm Web App lỗi.

## 4. Cách nhận biết đúng dự án nếu tên cũ khác

1. Mở dự án Google Apps Script.
2. Chọn **Triển khai → Quản lý việc triển khai**.
3. So sánh URL Web App với hai URL ở trên.
4. URL có đoạn `AKfycbx1...` là **máy chủ chính**.
5. URL có đoạn `AKfycby6...` là **đăng ký và dữ liệu học sinh**.

### Nhập mật khẩu Admin nhưng báo “Cần đăng nhập Admin để truy cập dữ liệu học sinh”

Thông báo này xuất phát từ máy chủ đăng ký, không phải kết quả kiểm tra mật khẩu Admin. Ngày 05/10/2026, kiểm tra công khai hai URL đang cấu hình cho thấy **cả URL máy chủ chính cũng trả version `2026-10-04-location-cache-v7`**. Tại thời điểm kiểm tra, endpoint đăng nhập đang chạy mã đăng ký học sinh.

1. Mở đúng dự án có deployment URL `AKfycbx1...` của **máy chủ chính**. Trong `Code.gs`, thay nội dung bằng file `apps-script/code_hoclieu.gs` trong máy. Kiểm tra dự án không có thêm tệp `.gs` khác định nghĩa lại `doGet`/`doPost` từ mã đăng ký.
2. Giữ Script Property `APP_ADMIN_PASSWORD` là mật khẩu Admin đang dùng; không dán mật khẩu vào mã nguồn. Nếu property này chưa có, đặt tại Project Settings → Script Properties.
3. Lưu rồi **Deploy → Manage deployments → Edit đúng deployment URL hiện tại → New version → Deploy**, chạy với tài khoản sở hữu đã cấp quyền.
4. Mở URL `/exec` máy chủ chính. Kết quả đúng là `KET NOI MAY CHU THANH CONG. Version: 2026-10-14-script-review-v10`. Nếu thêm `?action=version` mà nhận JSON version của dự án đăng ký, URL đó đang chạy mã đăng ký.
5. Tải lại website rồi đăng nhập. Dự án đăng ký `AKfycby6...` tiếp tục dùng `code_dangky.gs` và `Index.html` riêng.

Frontend đã có thông báo phân biệt lỗi triển khai này với mật khẩu sai; cần cập nhật website để áp dụng. Frontend không tự chuyển mật khẩu sang URL khác để thử đăng nhập.

## 5. Cách cập nhật và triển khai

1. Mở đúng dự án Apps Script.
2. Mở đúng file `Code.gs` hoặc `Index.html`.
3. Xóa nội dung cũ của file đó rồi dán toàn bộ nội dung file tương ứng trong máy.
4. Nhấn **Lưu**.
5. Chọn **Triển khai → Quản lý việc triển khai**.
6. Nhấn biểu tượng cây bút của bản Web App đang dùng.
7. Ở mục phiên bản, chọn **Phiên bản mới**.
8. Nhấn **Triển khai**. Không tạo Web App mới để URL hiện tại không thay đổi.

## 6. Sau khi cập nhật cột Khối

1. Triển khai lại dự án **ĐĂNG KÝ HỌC SINH - DỮ LIỆU SHEET**.
2. Vào Admin → Hồ sơ học sinh → Database học sinh.
3. Chọn đúng năm học.
4. Chọn **Tiện ích → Bổ sung cột Khối**.
5. Lặp lại cho từng năm học cần chuyển đổi.

Hệ thống sẽ tự suy ra `Khối 9` từ các lớp như `9`, `9A`, `9B`. Cột mới trên Google Sheet được thêm ở cuối bảng để không làm lệch dữ liệu cũ.
