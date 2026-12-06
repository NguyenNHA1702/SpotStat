import { AnimatePresence, motion } from 'framer-motion';
import { useMemo } from 'react';

interface ExplosionBurstProps {
  triggerKey: number | string;
  colors?: string[];
  particleCount?: number;
}

const DEFAULT_COLORS = ['#ff4d8d', '#1db954', '#7c3aed', '#f59e0b', '#38bdf8'];

export function ExplosionBurst({
  triggerKey,
  colors = DEFAULT_COLORS,
  particleCount = 28,
}: ExplosionBurstProps) {
  const particles = useMemo(() => {
    return Array.from({ length: particleCount }, (_, i) => {
      const angle = (i / particleCount) * Math.PI * 2 + (i % 3) * 0.14;
      const distance = 90 + ((i * 37) % 150);
      const size = 6 + ((i * 13) % 10);
      const rotate = ((i * 53) % 360) - 180;
      const shape = i % 3; // 0: circle, 1: pill, 2: diamond
      return {
        id: i,
        tx: Math.cos(angle) * distance,
        ty: Math.sin(angle) * distance,
        size,
        rotate,
        shape,
        color: colors[i % colors.length],
        delay: (i % 5) * 0.015,
      };
    });
  }, [particleCount, colors]);

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden flex items-center justify-center z-20">
      <AnimatePresence mode="popLayout">
        <motion.div
          key={triggerKey}
          className="relative flex items-center justify-center"
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          {/* Shockwave ring */}
          <motion.div
            initial={{ scale: 0.2, opacity: 0.85 }}
            animate={{ scale: 3.4, opacity: 0 }}
            transition={{ duration: 0.75, ease: 'easeOut' }}
            className="absolute w-24 h-24 rounded-full border-2"
            style={{ borderColor: colors[0] }}
          />
          <motion.div
            initial={{ scale: 0.1, opacity: 0.7 }}
            animate={{ scale: 2.3, opacity: 0 }}
            transition={{ duration: 0.55, ease: 'easeOut', delay: 0.06 }}
            className="absolute w-24 h-24 rounded-full border"
            style={{ borderColor: colors[1] ?? colors[0] }}
          />

          {/* Radial particles */}
          {particles.map((p) => (
            <motion.span
              key={p.id}
              initial={{ x: 0, y: 0, scale: 1.2, opacity: 1, rotate: 0 }}
              animate={{
                x: p.tx,
                y: p.ty,
                scale: 0,
                opacity: 0,
                rotate: p.rotate,
              }}
              transition={{
                duration: 0.85,
                delay: p.delay,
                ease: [0.16, 1, 0.3, 1],
              }}
              className="absolute block"
              style={{
                width: p.shape === 1 ? p.size * 1.8 : p.size,
                height: p.shape === 1 ? p.size * 0.6 : p.size,
                backgroundColor: p.color,
                borderRadius: p.shape === 2 ? '2px' : '9999px',
                boxShadow: `0 0 12px ${p.color}`,
              }}
            />
          ))}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
