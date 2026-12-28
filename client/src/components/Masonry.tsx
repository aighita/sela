'use client';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { gsap } from 'gsap';

const useMedia = (queries: string[], values: number[], defaultValue: number): number => {
  const get = useCallback(() => {
    if (typeof window === 'undefined') return defaultValue;
    return values[queries.findIndex(q => matchMedia(q).matches)] ?? defaultValue;
  }, [queries, values, defaultValue]);

  const [value, setValue] = useState<number>(get);

  useEffect(() => {
    const mediaQueries = queries.map(q => matchMedia(q));
    const handler = () => setValue(get);
    const frame = requestAnimationFrame(handler);
    mediaQueries.forEach(query => query.addEventListener('change', handler));
    return () => {
      cancelAnimationFrame(frame);
      mediaQueries.forEach(query => query.removeEventListener('change', handler));
    };
  }, [queries, get]);

  return value;
};

const useMeasure = <T extends HTMLElement>() => {
  const ref = useRef<T | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);

  return [ref, size] as const;
};

const preloadImages = async (urls: string[]): Promise<void> => {
  await Promise.all(
    urls.map(
      src =>
        new Promise<void>(resolve => {
          const img = new Image();
          img.src = src;
          img.onload = img.onerror = () => resolve();
        })
    )
  );
};

export interface MasonryItem {
  id: string;
  img?: string;
  url?: string;
  label?: string;
  height: number;
}

interface GridItem extends MasonryItem {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface MasonryProps {
  items: MasonryItem[];
  renderItem?: (item: MasonryItem) => React.ReactNode;
  onItemClick?: (item: MasonryItem) => void;
  selectedId?: string;
  fitToContainer?: boolean;
  onColumnsChange?: (columns: number) => void;
  ease?: string;
  duration?: number;
  stagger?: number;
  animateFrom?: 'bottom' | 'top' | 'left' | 'right' | 'center' | 'random';
  scaleOnHover?: boolean;
  hoverScale?: number;
  blurToFocus?: boolean;
  colorShiftOnHover?: boolean;
}

const COLUMN_QUERIES = ['(min-width:1500px)', '(min-width:1000px)', '(min-width:600px)', '(min-width:400px)'];
const COLUMN_COUNTS = [5, 4, 3, 2];

const Masonry: React.FC<MasonryProps> = ({
  items,
  renderItem,
  onItemClick,
  selectedId,
  fitToContainer = false,
  onColumnsChange,
  ease = 'power3.out',
  duration = 0.6,
  stagger = 0.05,
  animateFrom = 'bottom',
  scaleOnHover = true,
  hoverScale = 0.95,
  blurToFocus = true,
  colorShiftOnHover = false
}) => {
  const columns = useMedia(
    COLUMN_QUERIES,
    COLUMN_COUNTS,
    1
  );

  const [containerRef, { width, height }] = useMeasure<HTMLDivElement>();
  const [imagesReady, setImagesReady] = useState(false);

  const getInitialPosition = useCallback((item: GridItem) => {
    const containerRect = containerRef.current?.getBoundingClientRect();
    if (!containerRect) return { x: item.x, y: item.y };

    let direction = animateFrom;
    if (animateFrom === 'random') {
      const dirs = ['top', 'bottom', 'left', 'right'];
      direction = dirs[Math.floor(Math.random() * dirs.length)] as typeof animateFrom;
    }

    switch (direction) {
      case 'top':
        return { x: item.x, y: -200 };
      case 'bottom':
        return { x: item.x, y: window.innerHeight + 200 };
      case 'left':
        return { x: -200, y: item.y };
      case 'right':
        return { x: window.innerWidth + 200, y: item.y };
      case 'center':
        return {
          x: containerRect.width / 2 - item.w / 2,
          y: containerRect.height / 2 - item.h / 2
        };
      default:
        return { x: item.x, y: item.y + 100 };
    }
  }, [animateFrom, containerRef]);

  useEffect(() => {
    onColumnsChange?.(columns);
  }, [columns, onColumnsChange]);

  useEffect(() => {
    if (renderItem) return;
    let cancelled = false;
    preloadImages(items.flatMap(i => i.img ? [i.img] : [])).then(() => {
      if (!cancelled) setImagesReady(true);
    });
    return () => { cancelled = true; };
  }, [items, renderItem]);

  const grid = useMemo<GridItem[]>(() => {
    if (!width) return [];
    const colHeights = new Array(columns).fill(0);
    const gap = 16;
    const totalGaps = (columns - 1) * gap;
    const columnWidth = (width - totalGaps) / columns;

    const positioned = items.map(child => {
      const col = colHeights.indexOf(Math.min(...colHeights));
      const x = col * (columnWidth + gap);
      const height = child.height / 2;
      const y = colHeights[col];

      colHeights[col] += height + gap;
      return { ...child, x, y, w: columnWidth, h: height };
    });
    if (!fitToContainer || !height || !positioned.length) return positioned;
    const totalHeight = Math.max(...positioned.map(item => item.y + item.h));
    const factor = height / totalHeight;
    return positioned.map(item => ({ ...item, y: item.y * factor, h: item.h * factor }));
  }, [columns, items, width, height, fitToContainer]);

  const hasMounted = useRef(false);
  const previousIds = useRef(new Set<string>());

  useLayoutEffect(() => {
    if ((!renderItem && !imagesReady) || !grid.length) return;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const context = gsap.context(() => {

    grid.forEach((item, index) => {
      const selector = `[data-key="${item.id}"]`;
      const animProps = { x: item.x, y: item.y, width: item.w, height: item.h };

      if (!hasMounted.current) {
        const start = getInitialPosition(item);
        gsap.fromTo(
          selector,
          {
            opacity: 0,
            x: start.x,
            y: start.y,
            width: item.w,
            height: item.h,
            ...(blurToFocus && { filter: 'blur(10px)' })
          },
          {
            opacity: 1,
            ...animProps,
            ...(blurToFocus && { filter: 'blur(0px)' }),
            duration: reducedMotion ? 0 : 0.8,
            ease: 'power3.out',
            delay: reducedMotion ? 0 : index * stagger
          }
        );
      } else {
        if (!previousIds.current.has(item.id)) {
          gsap.set(selector, { ...animProps, opacity: 0 });
        }
        gsap.to(selector, {
          ...animProps,
          opacity: 1,
          filter: 'blur(0px)',
          duration: reducedMotion ? 0 : duration,
          ease,
          overwrite: 'auto'
        });
      }
    });
    }, containerRef);

    hasMounted.current = true;
    previousIds.current = new Set(grid.map(item => item.id));
    // Preserve current positions between layouts so existing cards reflow smoothly.
    return () => context.kill(false);
  }, [grid, imagesReady, stagger, blurToFocus, duration, ease, renderItem, getInitialPosition, containerRef]);

  const handleMouseEnter = (element: HTMLElement) => {
    if (scaleOnHover && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      gsap.to(element, {
        scale: hoverScale,
        duration: 0.3,
        ease: 'power2.out'
      });
    }
    if (colorShiftOnHover) {
      const overlay = element.querySelector('.color-overlay') as HTMLElement;
      if (overlay) gsap.to(overlay, { opacity: 0.3, duration: 0.3 });
    }
  };

  const handleMouseLeave = (element: HTMLElement) => {
    if (scaleOnHover && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      gsap.to(element, {
        scale: 1,
        duration: 0.3,
        ease: 'power2.out'
      });
    }
    if (colorShiftOnHover) {
      const overlay = element.querySelector('.color-overlay') as HTMLElement;
      if (overlay) gsap.to(overlay, { opacity: 0, duration: 0.3 });
    }
  };

  return (
    <div ref={containerRef} className="relative w-full" style={{ height: fitToContainer ? '100%' : Math.max(0, ...grid.map(item => item.y + item.h)) }}>
      {grid.map(item => (
        <button
          type="button"
          key={item.id}
          data-key={item.id}
          className="absolute cursor-pointer rounded-[10px] border-0 bg-transparent p-0 text-left focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-violet-300"
          aria-label={item.label ?? 'Explore this item'}
          aria-pressed={onItemClick ? selectedId === item.id : undefined}
          style={{ willChange: 'transform, width, height, opacity' }}
          onClick={() => {
            if (onItemClick) onItemClick(item);
            else if (item.url) window.open(item.url, '_blank', 'noopener');
          }}
          onMouseEnter={e => handleMouseEnter(e.currentTarget)}
          onMouseLeave={e => handleMouseLeave(e.currentTarget)}
        >
          {renderItem ? renderItem(item) : <div
            className="relative w-full h-full bg-cover bg-center rounded-[10px] shadow-[0px_10px_50px_-10px_rgba(0,0,0,0.2)] uppercase text-[10px] leading-[10px]"
            style={{ backgroundImage: `url(${item.img})` }}
          >
            {colorShiftOnHover && (
              <div className="color-overlay absolute inset-0 rounded-[10px] bg-gradient-to-tr from-pink-500/50 to-sky-500/50 opacity-0 pointer-events-none" />
            )}
          </div>}
        </button>
      ))}
    </div>
  );
};

export default Masonry;
