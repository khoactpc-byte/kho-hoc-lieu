// Physical columns supplied by the school, independent of the Script's logical order.
export const REGISTRATION_HEADERS = [
  'Dấu thời gian', 'Họ và tên', 'Ngày sinh', 'Giới tính', 'Dân tộc', 'Mã định danh', 'Ngày cấp', 'Số điện thoại', 'Lớp học', 'Năm nhập học',
  'Số nhà / Khu phố', 'Xã / Phường', 'Tỉnh / Thành', 'Số nhà / Khu phố kp', 'Xã / Phường hk', 'Tỉnh / Thành hk',
  'Tên cha', 'Năm sinh cha', 'Nghề nghiệp cha', 'SĐT cha', 'CCCD hoặc cmnd cha', 'Tên mẹ', 'Năm sinh mẹ', 'Nghề nghiệp mẹ', 'SĐT mẹ', 'CCCD hoặc CMND mẹ',
  'Tình trạng tạm trú', 'Đi xe', 'Link ảnh khai sinh', 'Link học bạ', 'Link ảnh/ ảnh thẻ', 'Link ảnh Căn cước', 'Link ảnh cư trú',
  'Học lực lớp 6', 'Hạnh kiểm lớp 6', 'Học lực lớp 7', 'Hạnh kiểm lớp 7', 'Học lực lớp 8', 'Hạnh kiểm lớp 8', 'Học lực lớp 9', 'Hạnh kiểm lớp 9',
  'Năm bỏ học', 'Trạng thái xử lý', 'Ghi chú xử lý', 'Tinh noi sinh', 'Huyen noi sinh', 'Xa noi sinh', 'Noi sinh day du', 'Tinh dang ky khai sinh', 'Huyen dang ky khai sinh', 'Xa dang ky khai sinh',
  'Tinh que quan', 'Huyen que quan', 'Xa que quan', 'Ma hoc sinh', 'Khối hiện tại', 'Lớp hiện tại', 'Năm học hiện tại', 'Cơ sở đăng ký', 'Mã cơ sở', 'Hậu tố lớp',
  '2023-2024', '2024-2025', '2025-2026', '2026-2027', '2027-2028', '2028-2029', 'Mã yêu cầu đăng ký', 'Kiểm tra yêu cầu đăng ký'
];
export const LEGACY_REGISTRATION_HEADERS = REGISTRATION_HEADERS.filter(header => !['Dân tộc', 'Ngày cấp', 'CCCD hoặc cmnd cha', 'CCCD hoặc CMND mẹ', 'Link ảnh cư trú', 'Mã yêu cầu đăng ký', 'Kiểm tra yêu cầu đăng ký'].includes(header) && !/^20\d{2}-20\d{2}$/.test(header));
