import { motion, useReducedMotion } from 'motion/react'
import type { ComponentPropsWithoutRef } from 'react'

/** A short, once-only entrance; no animation when reduced motion is requested. */
export function Reveal({ children, ...props }: ComponentPropsWithoutRef<'section'>) {
  const reduced = useReducedMotion()
  return (
    <motion.section
      className={props.className}
      id={props.id}
      aria-label={props['aria-label']}
      aria-labelledby={props['aria-labelledby']}
      initial={reduced ? false : { opacity: 0, y: 12 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.08 }}
      transition={{ duration: reduced ? 0 : 0.35, ease: 'easeOut' }}
    >
      {children}
    </motion.section>
  )
}
