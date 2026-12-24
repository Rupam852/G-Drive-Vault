import React, { useEffect, useState } from 'react';
import { Shield, AlertCircle } from 'lucide-react';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'https://g-drive-vault-api.onrender.com';

export default function OAuthCallback() {
  const [status, setStatus] = useState<'exchanging' | 'success' | 'error'>('exchanging');
  const [errorMessage, setErrorMessage] = useState<string>('');

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const oauthError = params.get('error');

    if (oauthError) {
      setStatus('error');
      setErrorMessage(oauthError === 'access_denied' ? 'Sign-in was cancelled.' : `Google returned an error: ${oauthError}`);
      return;
    }

    if (!code) {
      setStatus('error');
      setErrorMessage('Authorization code missing from callback URL.');
      return;
    }

    const exchangeCode = async () => {
      try {
        const redirectUri = `${window.location.origin}/auth/callback`;
        const response = await fetch(`${API_BASE_URL}/api/auth/native`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, redirectUri }),
        });

        if (!response.ok) {
          const errData = await response.json().catch(() => ({}));
          throw new Error(errData.message || 'Authentication failed on server.');
        }

        const authData = await response.json();
        setStatus('success');

        if (window.opener) {
          window.opener.postMessage(
            {
              type: 'OAUTH_AUTH_SUCCESS',
              tokens: authData.tokens,
            },
            window.location.origin
          );
          setTimeout(() => window.close(), 400);
        } else {
          localStorage.setItem('drive_vault_tokens', JSON.stringify(authData.tokens));
          window.location.replace('/');
        }
      } catch (err: any) {
        setStatus('error');
        setErrorMessage(err?.message || 'Could not complete sign-in. Please try again.');
      }
    };

    exchangeCode();
  }, []);

  return (
    <div className="min-h-screen bg-[#020617] text-slate-100 flex items-center justify-center p-6">
      <div className="max-w-sm w-full rounded-2xl bg-[#0F172A]/90 border border-white/10 p-6 text-center space-y-4 shadow-2xl">
        <div className="mx-auto w-12 h-12 rounded-2xl bg-blue-500/15 border border-blue-500/25 flex items-center justify-center">
          {status === 'error' ? (
            <AlertCircle className="w-6 h-6 text-red-400" />
          ) : (
            <Shield className="w-6 h-6 text-blue-400 animate-pulse" />
          )}
        </div>
        {status === 'exchanging' && (
          <>
            <h2 className="text-lg font-semibold">Completing Sign-In...</h2>
            <p className="text-sm text-slate-400">Verifying your Google Drive session securely.</p>
          </>
        )}
        {status === 'success' && (
          <>
            <h2 className="text-lg font-semibold text-emerald-400">Authentication Successful</h2>
            <p className="text-sm text-slate-400">Returning to Drive Vault...</p>
          </>
        )}
        {status === 'error' && (
          <>
            <h2 className="text-lg font-semibold text-red-400">Sign-In Failed</h2>
            <p className="text-sm text-slate-400">{errorMessage}</p>
            <button
              onClick={() => (window.opener ? window.close() : window.location.replace('/'))}
              className="mt-2 px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-sm font-medium transition-colors"
            >
              {window.opener ? 'Close Window' : 'Back to Login'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
