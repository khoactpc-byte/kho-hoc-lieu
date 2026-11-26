import { Component } from 'react';

export default class PageLoadBoundary extends Component {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <main className="app-route-loading"><section role="alert" className="mx-4 max-w-md rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm">
      <h1 className="text-lg font-bold text-slate-900">Chưa mở được trang</h1>
      <p className="my-3 text-sm text-slate-600">Kết nối bị gián đoạn hoặc phiên bản trang vừa thay đổi. Kiểm tra mạng rồi tải lại trang.</p>
      <button type="button" onClick={() => window.location.reload()} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white">Tải lại trang</button>
    </section></main>;
  }
}
