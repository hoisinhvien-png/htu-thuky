// Trạng thái dùng chung. Khóa dữ liệu chỉ nằm trong bộ nhớ và mất khi khóa hoặc tải lại trang.
export const state = { key: null, kdf: null, online: false, sites: [], groups: [], settings: {} };

export const plain = (text) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
