/**
 * RightDrawer — reusable right-side drawer
 * Design: Neon Ledger dark theme
 *
 * Fixed to the viewport (not affected by page scroll).
 * Slides in from the right. Dark overlay on the left.
 * X button at top-right of panel.
 */

import { useEffect, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '../lib/utils';
import { t } from '../lib/lang';

interface RightDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  /** Extra classes for the drawer panel (e.g. custom width) */
  className?: string;
}

export function RightDrawer({ open, onClose, title, subtitle, children, className }: RightDrawerProps) {
  // Lock body scroll while drawer is open
  useEffect(() => {
    if (open) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => { document.body.style.overflow = ''; };
  }, [open]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) { if (e.key === 'Escape') onClose(); }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  // Portal to <body>: a transformed ancestor (e.g. .animate-fade-in pages) would otherwise
  // become the containing block and pin this "fixed" drawer to the page instead of the screen.
  return createPortal(
    <div className="fixed inset-0 z-[70] flex justify-end" aria-modal="true" role="dialog">
      {/* Backdrop */}
      <div
        className="absolute inset-0"
        style={{ background: 'color-mix(in srgb, var(--nb-paper) 75%, transparent)', backdropFilter: 'blur(4px)' }}
        onClick={onClose}
      />

      {/* Drawer panel */}
      <div
        className={cn(
          'relative flex flex-col w-full max-w-sm h-full overflow-hidden',
          'animate-slide-in-right',
          className
        )}
        style={{ background: 'var(--card)', borderLeft: '1px solid var(--border)' }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-4 py-4 flex-shrink-0"
          style={{ background: 'var(--card)', borderBottom: '1px solid var(--border)' }}
        >
          <div className="min-w-0 flex-1 pr-3">
            <h2 className="text-base font-bold text-foreground truncate">{title}</h2>
            {subtitle && <p className="text-xs text-muted-foreground truncate mt-0.5">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            className="flex-shrink-0 p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
            aria-label={t('Close')}
          >
            <X size={18} />
          </button>
        </div>

        {/* Body — flex column so children own their own scroll areas */}
        <div className="flex-1 min-h-0 flex flex-col">
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
