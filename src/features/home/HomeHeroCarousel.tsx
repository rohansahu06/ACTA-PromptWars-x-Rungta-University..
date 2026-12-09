import { memo, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { HERO_SLIDES } from './homeConstants';

export const HomeHeroCarousel = memo(function HomeHeroCarousel() {
  const [slideIndex, setSlideIndex] = useState(0);
  const [failedImages, setFailedImages] = useState<Record<number, boolean>>({});

  useEffect(() => {
    const timer = setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) {
        setSlideIndex((prev) => (prev + 1) % HERO_SLIDES.length);
      }
    }, 6500);
    return () => clearInterval(timer);
  }, []);

  const currentSlide = HERO_SLIDES[slideIndex];

  return (
    <section
      aria-label="Featured capabilities gallery"
      className="relative overflow-hidden rounded-3xl border border-slate-200 bg-[#0d1017] shadow-2xl shadow-black/30 dark:border-white/[0.08]"
    >
      <div className="relative aspect-[16/9] max-h-[380px] w-full overflow-hidden">
        <AnimatePresence mode="wait">
          <motion.div
            key={currentSlide.src}
            initial={{ opacity: 0, scale: 1.02 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.65, ease: 'easeOut' }}
            className="absolute inset-0"
          >
            {!failedImages[slideIndex] ? (
              <img
                src={currentSlide.src}
                alt={currentSlide.alt}
                onError={() =>
                  setFailedImages((prev) => ({ ...prev, [slideIndex]: true }))
                }
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="h-full w-full bg-gradient-to-br from-[#101624] via-[#131c2e] to-[#0b0d11]" />
            )}
          </motion.div>
        </AnimatePresence>

        <div
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0b0d11] via-[#0b0d11]/45 to-black/15"
          aria-hidden="true"
        />

        <div className="absolute right-4 top-4 z-10 flex items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              setSlideIndex((prev) => (prev - 1 + HERO_SLIDES.length) % HERO_SLIDES.length)
            }
            aria-label="Previous hero image"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/40 text-zinc-200 backdrop-blur-sm transition-colors hover:bg-black/65"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setSlideIndex((prev) => (prev + 1) % HERO_SLIDES.length)}
            aria-label="Next hero image"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/15 bg-black/40 text-zinc-200 backdrop-blur-sm transition-colors hover:bg-black/65"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="absolute inset-x-0 bottom-0 z-10 flex flex-col justify-end p-6 sm:p-8">
          <p className="text-xs font-medium tracking-wider text-blue-400 uppercase">
            {currentSlide.eyebrow}
          </p>
          <h1 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-white sm:text-4xl">
            {currentSlide.title}
          </h1>
          <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
            <p className="max-w-xl text-sm text-zinc-300">{currentSlide.subtitle}</p>
            <div className="flex items-center gap-1.5" role="tablist" aria-label="Hero slides">
              {HERO_SLIDES.map((s, idx) => (
                <button
                  key={s.src}
                  type="button"
                  role="tab"
                  aria-selected={idx === slideIndex}
                  aria-label={`Show slide ${idx + 1}`}
                  onClick={() => setSlideIndex(idx)}
                  className={`h-1.5 rounded-full transition-all ${
                    idx === slideIndex ? 'w-6 bg-blue-500' : 'w-1.5 bg-white/35 hover:bg-white/60'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
});
