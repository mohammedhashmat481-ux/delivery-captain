import React, { useState } from 'react';
import { CustomerApiClient, CustomerApiError, CustomerAuthSession } from '../api/customerApi';

export interface CustomerAuthViewProps {
  api: CustomerApiClient;
  onAuthenticated: (session: CustomerAuthSession) => void;
  onCancel?: () => void;
}

export function CustomerAuthView({ api, onAuthenticated, onCancel }: CustomerAuthViewProps) {
  const [mode, setMode] = useState<'login' | 'register' | 'reset'>('login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phoneE164, setPhoneE164] = useState('+91');
  const [defaultCity, setDefaultCity] = useState('Ballari');
  const [defaultPincode, setDefaultPincode] = useState('583101');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        const session = await api.login(identifier.trim(), password);
        onAuthenticated(session);
      } else if (mode === 'register') {
        const session = await api.register({
          fullName: fullName.trim(),
          email: email.trim() || undefined,
          phoneE164: phoneE164.trim(),
          password,
          defaultCity: defaultCity.trim() || undefined,
          defaultPincode: defaultPincode.trim() || undefined,
        });
        onAuthenticated(session);
      } else {
        const res = await api.requestPasswordReset(identifier.trim());
        setNotice(res.message);
      }
    } catch (err) {
      setError(
        err instanceof CustomerApiError
          ? err.message
          : 'Unable to reach DeliveryCaptain right now. Please try again.',
      );
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="mx-auto max-w-md rounded-2xl border border-[#DCE3EB] bg-white p-6 shadow-sm">
      <div className="mb-5 flex items-center justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-[#C8431B]">
            DeliveryCaptain Account
          </p>
          <h2 className="text-xl font-bold text-[#173B57]">
            {mode === 'login'
              ? 'Sign in to continue'
              : mode === 'register'
                ? 'Create customer account'
                : 'Reset password'}
          </h2>
        </div>
        {onCancel ? (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-[#DCE3EB] px-3 py-1.5 text-xs font-medium text-[#173B57] hover:bg-[#F5F7FA]"
          >
            Back
          </button>
        ) : null}
      </div>

      <div className="mb-5 grid grid-cols-3 gap-1 rounded-xl bg-[#F5F7FA] p-1 text-xs font-semibold">
        <button
          type="button"
          onClick={() => {
            setMode('login');
            setError(null);
            setNotice(null);
          }}
          className={`rounded-lg py-2 ${mode === 'login' ? 'bg-[#173B57] text-white' : 'text-[#173B57]'}`}
        >
          Sign In
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('register');
            setError(null);
            setNotice(null);
          }}
          className={`rounded-lg py-2 ${mode === 'register' ? 'bg-[#173B57] text-white' : 'text-[#173B57]'}`}
        >
          Register
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('reset');
            setError(null);
            setNotice(null);
          }}
          className={`rounded-lg py-2 ${mode === 'reset' ? 'bg-[#173B57] text-white' : 'text-[#173B57]'}`}
        >
          Recovery
        </button>
      </div>

      {error ? (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
        >
          {error}
        </div>
      ) : null}

      {notice ? (
        <div className="mb-4 rounded-xl border border-[#249B65]/30 bg-[#249B65]/10 px-3.5 py-2.5 text-sm text-[#173B57]">
          {notice}
        </div>
      ) : null}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        {mode === 'register' ? (
          <>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-[#173B57]">Full Name</span>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Aarav Sharma"
                className="w-full rounded-xl border border-[#DCE3EB] px-3.5 py-2.5 text-sm focus:border-[#173B57] focus:outline-none"
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-[#173B57]">Mobile Number (E.164)</span>
              <input
                type="tel"
                required
                value={phoneE164}
                onChange={(e) => setPhoneE164(e.target.value)}
                placeholder="+919876543210"
                className="w-full rounded-xl border border-[#DCE3EB] px-3.5 py-2.5 text-sm focus:border-[#173B57] focus:outline-none"
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-[#173B57]">Email (Optional)</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-[#DCE3EB] px-3.5 py-2.5 text-sm focus:border-[#173B57] focus:outline-none"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-[#173B57]">City</span>
                <input
                  type="text"
                  value={defaultCity}
                  onChange={(e) => setDefaultCity(e.target.value)}
                  className="w-full rounded-xl border border-[#DCE3EB] px-3 py-2 text-sm"
                />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-[#173B57]">PIN Code</span>
                <input
                  type="text"
                  value={defaultPincode}
                  onChange={(e) => setDefaultPincode(e.target.value)}
                  className="w-full rounded-xl border border-[#DCE3EB] px-3 py-2 text-sm"
                />
              </label>
            </div>
          </>
        ) : (
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-[#173B57]">Email or Mobile Number</span>
            <input
              type="text"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="customer.1@deliverycaptain.local or +91..."
              className="w-full rounded-xl border border-[#DCE3EB] px-3.5 py-2.5 text-sm focus:border-[#173B57] focus:outline-none"
            />
          </label>
        )}

        {mode !== 'reset' ? (
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-[#173B57]">Password</span>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 8 characters"
              className="w-full rounded-xl border border-[#DCE3EB] px-3.5 py-2.5 text-sm focus:border-[#173B57] focus:outline-none"
            />
          </label>
        ) : null}

        <button
          type="submit"
          disabled={loading}
          className="w-full rounded-xl bg-[#FF7043] px-4 py-3 text-sm font-semibold text-white hover:bg-[#e65e33] disabled:opacity-60"
        >
          {loading
            ? 'Please wait...'
            : mode === 'login'
              ? 'Sign In'
              : mode === 'register'
                ? 'Create Account'
                : 'Send Recovery Code'}
        </button>
      </form>
    </section>
  );
}
