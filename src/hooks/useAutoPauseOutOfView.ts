import { useEffect, useId, useRef } from 'react';

const VIDEO_PLAY_EVENT = 'somoy:video-play-started';

export function notifyVideoPlaybackStart(playerId: string) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(VIDEO_PLAY_EVENT, { detail: { playerId } }));
}

interface UseAutoPauseOutOfViewOptions {
  /** Whether media is currently active/playing and should pause when scrolled out */
  isActive: boolean;
  /** Callback executed as soon as the container scrolls out of the visible viewport */
  onPauseRequired: () => void;
  /** Minimum visible fraction before pausing (default 0.2 = pause once 80% scrolled away) */
  minVisibleRatio?: number;
}

/**
 * Automatically pauses any playing video/embed when it scrolls out of view
 * (e.g. scrolling down so the video moves up off-screen) or when another
 * video player on the page begins playback.
 */
export function useAutoPauseOutOfView<T extends HTMLElement = HTMLDivElement>({
  isActive,
  onPauseRequired,
  minVisibleRatio = 0.2,
}: UseAutoPauseOutOfViewOptions) {
  const containerRef = useRef<T | null>(null);
  const playerId = useId();
  const pauseRef = useRef(onPauseRequired);
  pauseRef.current = onPauseRequired;

  // Pause when another player on the page starts playing
  useEffect(() => {
    if (!isActive || typeof window === 'undefined') return;
    const handleOtherPlay = (event: Event) => {
      const custom = event as CustomEvent<{ playerId?: string }>;
      if (custom.detail?.playerId && custom.detail.playerId !== playerId) {
        pauseRef.current();
      }
    };
    window.addEventListener(VIDEO_PLAY_EVENT, handleOtherPlay);
    return () => window.removeEventListener(VIDEO_PLAY_EVENT, handleOtherPlay);
  }, [isActive, playerId]);

  // Pause immediately when scrolled up/out of the visible viewport
  useEffect(() => {
    if (!isActive || typeof window === 'undefined') return;
    const target = containerRef.current;
    if (!target || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting || entry.intersectionRatio < minVisibleRatio) {
            pauseRef.current();
            break;
          }
        }
      },
      {
        root: null,
        // Account for top sticky header bar (~64px) so videos scrolling under it pause promptly
        rootMargin: '-64px 0px 0px 0px',
        threshold: [0, 0.1, 0.2, 0.35],
      }
    );

    observer.observe(target);
    return () => observer.disconnect();
  }, [isActive, minVisibleRatio]);

  return {
    containerRef,
    playerId,
    notifyStarted: () => notifyVideoPlaybackStart(playerId),
  };
}
