# Cập nhật website mới qua GitHub

## Ghi nhớ đăng nhập hoạt động qua gateway — 28/10/2026

Đã push frontend đã xuất bản và gateway mới vào `codex/cloudflare-live`, commit `0537b7b`, rồi chạy workflow thành công: https://github.com/khoactpc-byte/kho-hoc-lieu/actions/runs/40576457125 . API ghi nhớ đã qua probe thật tại cả Cloudflare/Netlify. Apps Script v20 và Netlify `6ae108d267e504d5ca69859b` đã cập nhật; vùng phiên dùng Netlify Blobs do Firestore đang hết quota. Không đưa Apps Script, khóa, env, output hoặc backend lên commit Cloudflare này. Xem `BAO_CAO_SUA_GHI_NHO_DANG_NHAP_2026-10-28.md`. Các ghi chú **chưa commit/push frontend** ở mục lịch sử trước lượt này đã được giải quyết bởi commit trên; các thay đổi backend và tài liệu mới còn giữ riêng trên máy.

## PWA, logo và mobile — 28/10/2026

Đã Direct Upload frontend mới lên production hiện tại: deployment `52a42c02-4067-4d23-8c7b-f6637a0d7ccb`, URL cài https://tthtcdtrungmytay.pages.dev/?install=1 . Gói 69 tệp, SHA-256 `39b85581b2a073b8a7fb7b518788006ce0087faa19e285411634eafe17f66173`. 17 kiểm thử frontend/gateway và build đạt; 12 tệp công khai khớp SHA-256 build, health `web-ready`; Chrome đã hiện nút cài và logo đúng. Đồng bộ frontend mới sang `.worktrees/cloudflare-live`, giữ gateway và cấu hình công khai riêng. Chưa cập nhật backend Netlify/Apps Script cho ghi nhớ đăng nhập 30 ngày, chưa cài thử trên điện thoại vật lý. **Chưa commit/push** checkout Cloudflare; không chạy workflow từ nguồn cũ trước khi giữ các sửa đã xuất bản. Xem `BAO_CAO_PWA_2026-10-28.md` và `output/reports/pwa-2026-10-28/`.

## Cắt vùng xem và nhận xét bài ôn tập — 26/10/2026

Gói mới có cắt vùng ảnh/PDF khi xem, đối chiếu bài theo số câu không cần chép đề, nhận xét mức chữ cho bài không có biểu điểm; giáo viên sửa, lưu/gửi và không quy đổi mức chữ vào sổ điểm. Apps Script v19 / Google 55 và Netlify `6adf1ee1edcf4c1532a900d2` đã cập nhật. ZIP SHA256 `eb17dbc02d3ebe77f2dfa2ce37697befc9a0d64798d34080f5bb879a879a66f1`. Xem [báo cáo nhận xét ôn tập](./BAO_CAO_NHAN_XET_ON_TAP_2026-10-26.md).

## Xoay ảnh/PDF bài làm — 26/10/2026

Thêm xoay trái/phải 90° dưới phần thu phóng và nút số độ về hướng gốc. PDF nhớ hướng riêng từng trang trong cửa sổ; nét chấm đi cùng trang và tọa độ vẽ mới vẫn quy về tệp gốc. Năm kiểm thử, lint, build và kiểm tra ảnh/PDF mẫu trên trình duyệt đạt. ZIP SHA256 `a7980839ac228f8288936a47af5f2add173e40bf948d77ec4cc374f86ae8ab15`. Chi tiết: `output/essay-rotation-2026-10-26/`. Không thay backend.

## Đã xuất bản: tải bài và chấm AI — 26/10/2026

Đã xuất bản trên Cloudflare, đồng bộ nguồn sang checkout Cloudflare. ZIP SHA256 `5972edf5a1d87ace9ac2c716ecf7f7937f2c55375f2f59750e374d51700745d0`: tải phần song song, bộ nhớ đệm theo phiên, xem riêng bản chấm nháp AI. Backend Netlify `6adf0fff40ec5c9866ec61f3` và Apps Script v18 / Google 54 đã cập nhật. Trang và các tài sản công khai khớp bản build cuối. Xem [báo cáo tải/chấm bài](./BAO_CAO_TAI_VA_CHAM_BAI_2026-10-26.md). Chưa commit/push các thay đổi trong checkout.

## Cột tuần tự co, tối đa 10 cột — 26/10/2026

Bỏ cố định 3/4 cột; dùng lưới tự xếp cột từ chiều rộng khả dụng, cột tối thiểu khoảng 200 px và tối đa 10 cột. Vùng danh sách được phép mở rộng theo màn hình, chỉ trong màn hình chọn tuần. Thanh tiến độ co giãn để dùng hết khoảng giữa tên tuần và tỷ lệ, bỏ khoảng trắng thừa trong từng hàng. Điện thoại giữ một cột. Dọn các quy tắc CSS ô vuông cũ còn áp chiều cao khác cho học sinh/giáo viên.

Đã kiểm tra trình duyệt: 1440 px → 6 cột, 1920 px → 9 cột, 2560 px → 10 cột; điện thoại → 1 cột, không tràn ngang. Build đạt; thay đổi chỉ ở CSS. ZIP SHA-256: `46a9af69f9d0a174f5e005df6a7c5e15e1a6e674f5404b2efcb1cb9402fedcb4`. Bằng chứng: `output/week-columns-2026-10-26/`. Chưa commit/push checkout Cloudflare.

## Thu gọn thanh tiến độ tuần — 26/10/2026

Chỉnh riêng CSS theo yêu cầu: thanh tiến độ đặt ngay sau tên tuần với khe 6 px, giới hạn rộng 140 px, cao 6 px; tỷ lệ nằm sát sau thanh. Hàng máy tính giảm từ 44 xuống 34 px, điện thoại 38 px; giảm khoảng cách giữa hàng từ 8 xuống 6 px. Giữ bố cục 3/4 cột trên máy tính, một cột trên điện thoại. Không đổi cách tính hoặc tải dữ liệu. Đã kiểm tra bố cục thật, điện thoại không tràn ngang; build đạt. ZIP SHA-256: `492f4ae249780e01256632adb6e9c375763e437ec4df6073ee6911fa2083f648`. Bằng chứng: `output/week-progress-compact-2026-10-26/`. Chưa commit/push checkout Cloudflare.

## Danh sách tuần dạng hàng và tiến độ học trung bình lớp — 26/10/2026

Đổi các ô tuần vuông thành hàng “Tuần N — thanh tiến độ — %”. Dùng chiều rộng thực của vùng nội dung: điện thoại một cột, cửa sổ vừa ba cột, màn hình rộng bốn cột. Tuần kiểm tra giữ màu/nhãn riêng và không gán phần trăm học khi chưa có quy tắc tiến độ cho bài thi; dấu có bài kiểm tra vẫn hiện cạnh tuần.

Theo lựa chọn trực tiếp của người dùng, giáo viên xem trung bình lớp đang chọn; học sinh xem tiến độ riêng. Lấy đúng năm/cơ sở/lớp/môn, tính cả học sinh trong lớp chưa học là 0%, bỏ hồ sơ đã nghỉ/hoàn thành và khử bản ghi trùng. Tiến độ lý thuyết và bài tự luyện dùng cùng trọng số với màn hình học sinh; thời gian trùng lấy mức cao nhất, không cộng dồn. Chờ đủ học liệu/kết quả/tiến độ/danh sách lớp mới hiện tỷ lệ. Admin hỗ trợ chỉ mở thêm hai nguồn cần cho trung bình tuần, không mở bài nộp tự luận.

Đã kiểm tra dữ liệu local thực: lớp 6A 10 học sinh, tuần 1 trung bình 21%; cửa sổ thường ba cột, 1440 px bốn cột, điện thoại một cột và không tràn ngang. Năm kiểm thử tính trung bình/phạm vi/tải dữ liệu/điều hướng/hỗ trợ giáo viên, lint và build đạt. ZIP SHA-256: `5929a772ad0165cfa4004e811ed288e1306d4a79d6124b232911d8129eca93da`. Ảnh và bằng chứng ở `output/week-progress-2026-10-26/`. Không sửa dữ liệu học sinh hoặc backend; chưa commit/push checkout Cloudflare.

## Học bạ tự cập nhật từ 2025–2026, mốc năm cũ chuyển vào Cài đặt — 26/10/2026

Theo điều chỉnh mới của người dùng, bỏ ô “Ghi kết quả từ năm”, thông báo khoảng năm và nút “In riêng năm 2023–2024 / 2024–2025” ở thanh bên. Bỏ cả ô “In từ năm học” trùng lặp trong hộp in; giữ lựa chọn in tất cả các năm hoặc một năm học. Điểm tiếp tục tự lấy theo đúng sổ/năm/học sinh. Mốc mặc định chung là 2025–2026, bỏ qua tùy chọn năm cũ lưu riêng trong trình duyệt. Muốn mở/in 2023–2024 hoặc 2024–2025: Cài đặt → Cài đặt học bạ → Năm sớm nhất trong học bạ → Lưu. Giá trị `transcriptFirstSchoolYear` lưu cùng settings/global qua cơ chế cài đặt đang có; không đổi năm hệ thống hoặc dữ liệu điểm. Năm trước mốc cấu hình có thông báo rõ trên màn hình xem.

Năm kiểm thử tích hợp học bạ/cài đặt, lint và build đạt. ZIP SHA-256: `6191b82b7c28ac4fa6e9c4f5bcabae18c1252117cbcada0d42c99f98f258e273`. Bằng chứng: `output/transcript-settings-2026-10-26/`. Thay thế thiết kế chọn năm trong mục ngay bên dưới. Không thay backend hoặc Apps Script; chưa commit/push checkout Cloudflare.

## Sửa học bạ hai năm 2023–2024, 2024–2025 — 26/10/2026

Bản mới chặn năm bắt đầu học bạ muộn hơn năm admin đang xem. Tùy chọn đã nhớ từ 2025/2026 được giới hạn theo năm mở hiện tại, không làm mất tùy chọn khi quay lại sổ mới; danh sách không còn năm tương lai. Phạm vi trang kết quả luôn bao gồm năm đang xem khi có học sinh THCS, kể cả mốc nhập học bất nhất. Nhãn đổi thành “Ghi kết quả từ năm”, kèm “Đến năm …; điểm tự lấy từ sổ điểm của từng năm”. Không ghi lại điểm hoặc sửa hồ sơ. Đã đối chiếu local 2024–2025, khối 8: Văn HK1/HK2/cả năm đều 6,3; kiểm thử cả 2023–2024 và bản in bằng dữ liệu mẫu, không lẫn điểm năm khác. Các ô năm cũ không có điểm vẫn để trống. Bốn kiểm thử tích hợp và tám kiểm thử sổ điểm/tính điểm/phân lớp đều đạt; lint và build đạt. ZIP SHA-256: `991e5bb25fa94ec883c40d07210efcf2a9e6e5b71346e430d3d0c618eeb48188`. Bằng chứng ở `output/transcript-old-years-2026-10-26/`. Chưa commit/push checkout Cloudflare.

## Form tìm kiếm hiện sẵn các trường — 26/10/2026

Theo mẫu người dùng gửi, bản mới thay cách thêm từng điều kiện bằng form gọn ba cột: họ tên/mã/điện thoại gõ trực tiếp; giới tính, lớp, khối, năm và địa chỉ chọn từ dữ liệu hiện có. Hiện sẵn 12 trường cơ bản và 12 trường nơi sinh/hiện tại/thường trú/quê quán; các trường phụ huynh, giấy tờ, học tập và địa chỉ khác thu gọn bên dưới. Các mục đã nhập/chọn kết hợp VÀ; mục để trống được bỏ qua. Bấm Lọc mới áp dụng, Hủy giữ nguyên kết quả. Đã kiểm tra lọc phường hiện tại: xem trước và áp dụng khớp nhau; giao diện điện thoại 375 px không tràn ngang. Sáu kiểm thử, lint và build đạt. ZIP SHA-256: `acc2e2039a7ac58638cbc19b18224598f6a690bb548ee2eca69a03d4a93422c3`. Bằng chứng ở `output/student-search-form-2026-10-26/`. Thay thế giao diện tìm kiếm nhiều điều kiện trong mục bên dưới; không thay backend/Apps Script. Checkout vẫn chưa commit/push GitHub.

## Form tìm kiếm học sinh nhiều điều kiện — 26/10/2026

Đã Direct Upload bản đổi nút Tìm kiếm thành form lọc hơn 50 mục hồ sơ, gồm cả cột ẩn. Hỗ trợ VÀ/HOẶC, gợi ý dữ liệu sẵn có, có chứa/bằng/khác, thông tin trống/đã có, thiếu giấy tờ và khoảng ngày/năm. Form có số kết quả dự kiến; chỉ áp dụng khi bấm Áp dụng, Hủy giữ nguyên bộ lọc đã áp dụng. Kết hợp với khối/lớp/trạng thái/cột; Xóa lọc xóa cả điều kiện tìm kiếm. Năm kiểm thử, lint và build đạt; đã kiểm tra giao diện local và điện thoại 375 px, áp dụng hai điều kiện cho kết quả khớp dự kiến. Bằng chứng ở `output/student-search-2026-10-26/`. ZIP SHA-256: `6a1ad17cfd39d2b719907bf99378d7d8280ea784a263ea0fe520b12444818e6f`. Không thay backend/Apps Script hoặc dữ liệu hồ sơ. Chưa commit/push checkout Cloudflare lên GitHub.

## Thanh công cụ học sinh gọn hơn — 26/10/2026

Đã xuất bản tiếp bản tự co thanh nút theo chiều rộng thực tế: chữ 10,5–14 px, biểu tượng và khoảng đệm co cùng nhau; giữ một hàng, cuộn ngang trên màn hình quá hẹp. Đã kiểm tra ở 1440, 900 và 375 px; hai kiểm thử giao diện liên quan, lint và build đạt. JS/CSS công khai đã đối chiếu khớp build (`HocSinhManager-1tyZcB11.js`, `index-BSRprswG.css`). ZIP SHA-256 cuối: `634cb26d5be478c6a21a473b167cfbab357302cab087b165459e773194b6abbb`. Ảnh cuối: `output/compact-sheet-sync-2026-10-26/toolbar-single-row.png`.

Đã Direct Upload bản đưa nút Đồng bộ sang Sheet cạnh Điểm danh, chỉ hiện khi có hồ sơ chờ và bỏ hàng nhắc riêng. Đã kiểm tra local với 2 hồ sơ chờ, hai nút sát nhau và cùng hàng; tiêu đề giữ trên một dòng khi thanh nút cần xuống dòng. Ba kiểm thử giao diện/đồng bộ liên quan, lint và build đều đạt. Index, bundle App và `HocSinhManager-CukYfTOB.js` trên production đã đối chiếu SHA-256 khớp build; health trả `web-ready`. ZIP SHA-256: `25c146c98216f488565acf18bbc4c7fd43908fc4543dd30a28a49bc6c3c47145`. Bằng chứng ở `output/compact-sheet-sync-2026-10-26/`. Không thay Apps Script v17 / Google 53. Checkout Cloudflare vẫn chưa commit/push lên GitHub.

## Lượt cập nhật tạo câu hỏi nhanh — 25–26/10/2026

Theo yêu cầu trực tiếp của chủ dự án, bản mới đã được xuất bản bằng **Direct Upload** trên dự án `htcdtrungmytay`, giữ https://tthtcdtrungmytay.pages.dev/. Checkout `.worktrees/cloudflare-live` đã nhận các sửa tạo nhanh, kiểm tra công thức và chặn ký hiệu sai `\\/in`; gói build cuối có 58 tệp, SHA-256 `83789087eb011b9a167779003abf2f795b388176631928bb59d241aeaf3d1af3`. Apps Script chính đã triển khai v16 / Google 52 trên URL hiện có. Tệp công khai đã đối chiếu khớp build cuối và health trả `web-ready`.

Deployment cuối là `c3982caa` (đã thay bản trung gian `40990f01`). Đã đăng nhập giáo viên và thử tạo 10 câu Toán 6 tuần 1 trên production cuối thành công; không có lỗi hiển thị MathJax hoặc banner lỗi.

Lượt này **chưa commit/push** thay đổi trong checkout Cloudflare lên GitHub. Trước khi chạy workflow lần sau, phải giữ và đưa các sửa đã xuất bản này vào nhánh `codex/cloudflare-live` để tránh triển khai lại mã cũ. Không đưa Apps Script hoặc output/private env lên GitHub. Xem [báo cáo tạo câu hỏi nhanh](./BAO_CAO_TAO_CAU_HOI_NHANH_2026-10-25.md).

Đã kiểm tra dashboard ngày 25/10/2026: dự án Cloudflare là `htcdtrungmytay`, địa chỉ production hiện tại là `https://tthtcdtrungmytay.pages.dev/`, nguồn ghi **No Git connection**. Dự án Direct Upload không chuyển sang Git integration trực tiếp; có thể dùng GitHub Actions để giữ dự án và địa chỉ hiện có.

Kho mã hiện có: `https://github.com/khoactpc-byte/kho-hoc-lieu`. Mã Cloudflare nằm trong nhánh `codex/cloudflare-live`, ở checkout `.worktrees/cloudflare-live`. Không đưa toàn bộ mã nhánh này đè lên `main`: nhánh `main` còn phục vụ bản Netlify cũ.

Workflow `.github/workflows/cloudflare-pages.yml` chạy thủ công tại **Actions → Update Cloudflare website → Run workflow**, chọn workflow ở `main`. Nhập SHA đầy đủ của commit đã duyệt ở đầu nhánh `codex/cloudflare-live`. Workflow đối chiếu SHA, cài từ lockfile, chạy lint, test web và Firestore Emulator, sau đó lưu gói cùng SHA-256. Để phát hành, chọn **Publish** trong lần chạy đã xác nhận. Job phát hành kiểm tra lại gói của chính lần chạy đó rồi triển khai Pages vào dự án hiện có. Cron Worker, Firestore Rules và Apps Script có bước triển khai riêng.

Cấu hình đã áp dụng ngày 25/10/2026:

- Mã web mới, đăng nhập chung và in học bạ năm cũ đã lên nhánh `codex/cloudflare-live`, commit ứng dụng `c1f8fb4`. Không đưa Apps Script, `.env`, dữ liệu riêng, output hoặc khóa máy chủ lên GitHub.
- Riêng workflow đã lên nhánh mặc định `main`, commit `9062631` với `[skip ci]`, để hiện nút **Run workflow**; các thay đổi ứng dụng và backend ở thư mục chính chưa được đưa lên `main`.
- Đã lưu hai Actions secrets `CLOUDFLARE_ACCOUNT_ID` và `CLOUDFLARE_API_TOKEN`. Token có tên `GitHub kho-hoc-lieu Cloudflare Pages`, quyền **Account → Cloudflare Pages → Edit**, giới hạn một tài khoản hiện có. Token ban đầu đã được thay và vô hiệu hóa trước khi lưu token mới vào GitHub theo phê duyệt riêng của chủ tài khoản. Không lưu giá trị token trong tài liệu, mã nguồn hoặc file trên máy.
- Đã lưu đủ bốn Actions variables công khai `VITE_SUPABASE_LESSONS_ENABLED`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`, `VITE_SUPABASE_LESSON_SYNC_ENABLED`, lấy đúng giá trị đang dùng trong `.cloudflare-public-env/.env.production.local`. Không dùng khóa Supabase bí mật.
- Apps Script chính đã triển khai v14 / Google 50, giữ nguyên URL; endpoint thật đã trả đúng v14. Đăng nhập bằng thông tin người dùng nhập sẵn trên local đã vào được giao diện giáo viên. Không thử ghi dữ liệu học sinh thật để kiểm tra triển khai.

Lần chạy đầu tiên đã **Success**: https://github.com/khoactpc-byte/kho-hoc-lieu/actions/runs/40116806908 . Tổng thời gian 1 phút, job triển khai 52 giây. Đã mở lại trang production, kiểm tra có nút đăng nhập/đăng ký và `/.site/health` trả `web-ready`. Kết quả này xác nhận luồng build và triển khai; không coi là đã kiểm thử ghi điểm/hồ sơ/chấm bài thật.

Chọn từng tệp cần phát hành trước khi chạy `up-github.bat` từ checkout Cloudflare. Xem các tệp staged và các commit script liệt kê trước khi xác nhận. Sau khi cả workflow trên `main` và mã trên `codex/cloudflare-live` đã được cập nhật theo quy trình này, dùng `git rev-parse HEAD` tại checkout Cloudflare để lấy SHA nhập vào GitHub Actions. Dùng lượt chạy mặc định để kiểm tra và lấy gói thử. `npm test` và `npm run check:syntax` vẫn được chạy riêng trên máy có nguồn Apps Script. [Mở workflow GitHub Actions](https://github.com/khoactpc-byte/kho-hoc-lieu/actions/workflows/cloudflare-pages.yml)

Tài liệu chính thức: https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/
