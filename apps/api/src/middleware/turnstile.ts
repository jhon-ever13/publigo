import { TURNSTILE_TEST_SECRET_KEY } from '@anunciaedge/shared';
import type { Bindings } from '../env.js';

export interface TurnstileVerificationResult {
  success: boolean;
  errorCodes?: string[];
}

/**
 * Valida tokens de Cloudflare Turnstile (RF-01, RNF-04, CP-01).
 * En entornos `dev` y `test` acepta tokens de prueba controlados y rechaza
 * tokens vacíos o explícitamente inválidos para que CP-01 se verifique sin red externa.
 */
export async function verifyTurnstileToken(
  token: string | undefined | null,
  remoteIp: string | undefined,
  env: Bindings,
): Promise<TurnstileVerificationResult> {
  if (!token || token.trim().length < 4) {
    return { success: false, errorCodes: ['missing-input-response'] };
  }

  const cleanToken = token.trim();
  const isLocalEnv = env.ENVIRONMENT === 'dev' || env.ENVIRONMENT === 'test';
  const secretKey = env.TURNSTILE_SECRET_KEY || (isLocalEnv ? TURNSTILE_TEST_SECRET_KEY : undefined);
  if (!secretKey || (!isLocalEnv && secretKey === TURNSTILE_TEST_SECRET_KEY)) {
    return { success: false, errorCodes: ['missing-production-secret'] };
  }

  if (isLocalEnv) {
    if (
      cleanToken === 'invalid' ||
      cleanToken === 'invalid-token' ||
      cleanToken === 'fail' ||
      cleanToken.startsWith('invalid_')
    ) {
      return { success: false, errorCodes: ['invalid-input-response'] };
    }
    if (
      cleanToken === 'test-turnstile-ok' ||
      cleanToken === 'XXXX.DUMMY.TOKEN.XXXX' ||
      cleanToken.startsWith('turnstile_ok_')
    ) {
      return { success: true };
    }
    // En test/dev sin red externa, solo aceptar tokens de prueba explícitos
    if (env.ENVIRONMENT === 'test') {
      return { success: false, errorCodes: ['invalid-input-response'] };
    }
  }

  try {
    const formData = new FormData();
    formData.append('secret', secretKey);
    formData.append('response', cleanToken);
    if (remoteIp) {
      formData.append('remoteip', remoteIp);
    }

    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: formData,
    });

    if (!res.ok) {
      return { success: false, errorCodes: [`http-${res.status}`] };
    }

    const data = (await res.json()) as { success?: boolean; 'error-codes'?: string[] };
    return {
      success: Boolean(data.success),
      errorCodes: data['error-codes'],
    };
  } catch {
    return { success: false, errorCodes: ['network-error'] };
  }
}
