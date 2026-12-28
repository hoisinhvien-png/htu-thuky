// Trạng thái dùng chung. Khóa dữ liệu chỉ nằm trong bộ nhớ và mất khi khóa hoặc tải lại trang.
// user: { id, username, email, displayName, hasVault, hasGoogle }
export const state = { user: null, key: null, google: false, online: false, sites: [], groups: [], settings: {} };

export const plain = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
