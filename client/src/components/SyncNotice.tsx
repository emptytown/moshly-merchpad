/**
 * SyncNotice: says when sales and changes are only on this device, and why.
 * Nothing is shown while everything reaches the server.
 */

import { CloudOff, LogIn, TriangleAlert } from 'lucide-react';
import { useMoshlyAuth } from '../contexts/MoshlyAuthContext';
import { signInAgain } from '../lib/shell';
import { useSyncState } from '../lib/syncWorker';
import { t } from '../lib/lang';

export default function SyncNotice() {
  const { pending, problem } = useSyncState();
  const { sessionEnded } = useMoshlyAuth();
  const signedOut = sessionEnded || problem === 'signed-out';
  if (!signedOut && (!problem || pending === 0)) return null;

  const one = pending === 1, n = pending;
  const Icon = problem === 'offline' && !signedOut ? CloudOff : TriangleAlert;
  const text = signedOut
    ? pending > 0
      ? t(one ? 'You are signed out. 1 change is only on this device.' : 'You are signed out. {n} changes are only on this device.', { n })
      : t('You are signed out. New sales stay on this device only.')
    : problem === 'offline'
      ? t(one ? 'No connection. 1 change is saved on this device and will be sent later.' : 'No connection. {n} changes are saved on this device and will be sent later.', { n })
      : t(one ? '1 change is not on the server yet. MerchPad keeps trying.' : '{n} changes are not on the server yet. MerchPad keeps trying.', { n });

  return (
    <div role="status" className="mp-sync-notice sticky top-0 z-[45] flex items-center gap-3 px-4 py-2.5 text-sm font-semibold"
      style={{
        background: signedOut ? 'var(--mp-warn)' : 'var(--nb-card)',
        color: signedOut ? 'var(--nb-paper)' : 'var(--nb-ink)',
        borderBottom: '1px solid var(--nb-line)',
      }}>
      <Icon size={16} className="flex-shrink-0" aria-hidden />
      <span className="flex-1 min-w-0">{text}</span>
      {signedOut && (
        <button type="button" onClick={signInAgain}
          className="flex-shrink-0 inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-lg text-sm font-bold"
          style={{ background: 'var(--nb-paper)', color: 'var(--nb-ink)' }}>
          <LogIn size={14} aria-hidden /> {t('Sign in')}
        </button>
      )}
    </div>
  );
}
