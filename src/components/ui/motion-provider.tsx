'use client';

import type { ReactNode } from 'react';
import { MotionConfig, motion, useReducedMotion } from 'motion/react';

export const RPM_EASE_SMOOTH_OUT = [0.22, 1, 0.36, 1] as const;

export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <MotionConfig
      reducedMotion="user"
      transition={{ duration: 0.22, ease: RPM_EASE_SMOOTH_OUT }}
    >
      {children}
    </MotionConfig>
  );
}

export function PageReveal({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  const prefersReduced = useReducedMotion();

  if (prefersReduced) {
    return <div className={className}>{children}</div>;
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: RPM_EASE_SMOOTH_OUT }}
      className={className}
    >
      {children}
    </motion.div>
  );
}
