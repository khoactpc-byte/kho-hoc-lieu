import { useState } from 'react';
import { Eye, EyeOff, Lock, X } from 'lucide-react';
import LoginSubmitButton from './LoginSubmitButton';

export default function UnifiedLoginDialog({ username, password, onUsernameChange, onPasswordChange, onSubmit, onClose, onRegister, pending, error, remember = true, onRememberChange }) {
  const [visible, setVisible] = useState(false);
  const shouldAutoFocus = typeof window === 'undefined' || !window.matchMedia?.('(pointer: coarse)')?.matches;
  return <div className="fixed inset-0 z-[160] flex items-center justify-center bg-slate-900/60 p-3 sm:p-4 backdrop-blur-sm">
    <section role="dialog" aria-modal="true" aria-labelledby="unified-login-title" className="max-h-[calc(100dvh-1.5rem)] w-full max-w-sm overflow-y-auto overscroll-contain rounded-2xl bg-white p-5 sm:p-6 shadow-2xl">
      <div className="mb-3 sm:mb-4 flex items-center justify-between gap-3">
        <h2 id="unified-login-title" className="flex items-center gap-2 text-lg sm:text-xl font-bold text-slate-900"><Lock className="h-5 w-5 shrink-0 text-blue-700" />Đăng nhập</h2>
        <button type="button" onClick={onClose} aria-label="Đóng đăng nhập" className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"><X className="h-5 w-5" /></button>
      </div>
      <p className="mb-4 text-sm text-slate-500">Dùng mã học sinh hoặc tài khoản đã được cấp.</p>
      <form onSubmit={event => { event.preventDefault(); onSubmit(); }} className="space-y-4" aria-busy={pending}>
        <label className="block text-sm font-medium text-slate-700">Tên đăng nhập / Mã học sinh
          <input name="username" autoFocus={shouldAutoFocus} required maxLength={40} autoComplete="username" autoCapitalize="none" spellCheck={false} value={username} onChange={event => onUsernameChange(event.target.value)} disabled={pending} className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 p-3 text-base" />
        </label>
        <label className="block text-sm font-medium text-slate-700">Mật khẩu
          <span className="relative mt-1 block"><input name="password" aria-label="Mật khẩu" required maxLength={256} autoComplete="current-password" type={visible ? 'text' : 'password'} value={password} onChange={event => onPasswordChange(event.target.value)} disabled={pending} className="min-h-[44px] w-full rounded-lg border border-slate-300 p-3 pr-12 text-base" />
            <button type="button" onClick={() => setVisible(!visible)} aria-label={visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'} className="absolute inset-y-0 right-0 flex w-11 items-center justify-center text-slate-500">{visible ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}</button>
          </span>
        </label>
        <div><label className="flex min-h-[36px] cursor-pointer items-center gap-2.5 text-sm text-slate-700"><input type="checkbox" name="remember" checked={remember} onChange={event => onRememberChange?.(event.target.checked)} disabled={pending} className="h-4 w-4 accent-blue-600" />Nhớ đăng nhập trên thiết bị này</label><p className="mt-1 text-xs text-slate-500">Giữ đăng nhập tối đa 30 ngày. Bỏ chọn nếu dùng máy chung.</p></div>
        {error && <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-sm font-medium text-rose-700">{error}</p>}
        <div className="flex"><LoginSubmitButton type="submit" pending={pending} /></div>
      </form>
      <p className="mt-4 text-xs text-slate-500">Quên tài khoản hoặc mật khẩu? Liên hệ giáo viên hoặc quản trị để được cấp lại.</p>
      <button type="button" onClick={onRegister} disabled={pending} className="mt-3 min-h-[44px] w-full rounded-lg border border-emerald-200 py-2.5 text-sm font-semibold text-emerald-700 hover:bg-emerald-50">Chưa có hồ sơ? Đăng ký mới</button>
    </section>
  </div>;
}
