import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useI18n } from '../lib/i18n';
import type { Theme } from '../lib/types';
import DeskClock from './DeskClock';

interface DeskZoomValue {
  startZoom: (subjectId: string, scene: HTMLElement | null, theme: Theme) => void;
}

const DeskZoomContext = createContext<DeskZoomValue | null>(null);

const REDUCE_QUERY = '(prefers-reduced-motion: reduce)';
/* Laptop screen centre inside the photo. */
const FX = 0.542;
const FY = 0.736;

interface FlyState {
  left: number;
  top: number;
  width: number;
  height: number;
  tx: number;
  ty: number;
  k: number;
  day: boolean;
}

/**
 * Owns the zoom overlay outside the routes so it survives the navigation to /timer
 * and removes itself after the fade.
 */
export function DeskZoomProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate();
  const [fly, setFly] = useState<FlyState | null>(null);
  const flyRef = useRef<HTMLDivElement>(null);
  const flyingRef = useRef(false);
  const subjectRef = useRef<string | null>(null);

  const startZoom = useCallback(
    (subjectId: string, scene: HTMLElement | null, theme: Theme) => {
      if (window.matchMedia(REDUCE_QUERY).matches || !scene) {
        navigate('/timer', { state: { subjectId } });
        return;
      }
      if (flyingRef.current) return;
      flyingRef.current = true;
      const r = scene.getBoundingClientRect();
      const k = Math.max(window.innerWidth / (r.width * 0.33), window.innerHeight / (r.height * 0.22));
      const tx = window.innerWidth / 2 - (r.left + r.width * FX);
      const ty = window.innerHeight / 2 - (r.top + r.height * FY);
      subjectRef.current = subjectId;
      setFly({
        left: r.left,
        top: r.top,
        width: r.width,
        height: r.height,
        tx,
        ty,
        k,
        day: theme === 'light',
      });
    },
    [navigate],
  );

  useEffect(() => {
    if (!fly || !flyRef.current) return;
    const el = flyRef.current;
    let cancelled = false;
    const run = async () => {
      try {
        await el.animate(
          [
            { transform: 'none', filter: 'blur(0)' },
            { offset: 0.7, filter: 'blur(0)' },
            { transform: `translate(${fly.tx}px, ${fly.ty}px) scale(${fly.k})`, filter: 'blur(3px)' },
          ],
          { duration: 850, easing: 'cubic-bezier(.65,0,.3,1)', fill: 'forwards' },
        ).finished;
        if (cancelled) return;
        navigate('/timer', { state: { subjectId: subjectRef.current, fromDesk: true } });
        await el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, fill: 'forwards' }).finished;
      } catch {
        /* animation can be cancelled when the tab closes */
      } finally {
        if (!cancelled) {
          setFly(null);
          flyingRef.current = false;
          subjectRef.current = null;
        }
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [fly, navigate]);

  const value = useMemo<DeskZoomValue>(() => ({ startZoom }), [startZoom]);

  return (
    <DeskZoomContext.Provider value={value}>
      {children}
      {fly
        ? createPortal(
            <div
              ref={flyRef}
              className="desk-theme desk-fly"
              style={{
                left: fly.left,
                top: fly.top,
                width: fly.width,
                height: fly.height,
                transformOrigin: `${FX * 100}% ${FY * 100}%`,
              }}
            >
              <img src={fly.day ? '/desk/day.jpg' : '/desk/night.jpg'} alt="" />
              <DeskClock />
            </div>,
            document.body,
          )
        : null}
    </DeskZoomContext.Provider>
  );
}

function useDeskZoom(): DeskZoomValue {
  const ctx = useContext(DeskZoomContext);
  if (!ctx) throw new Error('useDeskZoom must be used inside DeskZoomProvider');
  return ctx;
}

export interface DeskSubject {
  id: string;
  name: string;
}

const HEIGHTS = [76, 82, 70, 80, 72];
const WIDTHS = [34, 38, 32, 40, 30];

export default function StudyDesk({ subjects }: { subjects: DeskSubject[] }) {
  const { settings } = useAuth();
  const { t } = useI18n();
  const { startZoom } = useDeskZoom();
  const sceneRef = useRef<HTMLDivElement>(null);
  const [picked, setPicked] = useState<number | null>(null);

  const count = subjects.length;
  const current = picked != null && picked < count ? picked : Math.min(1, Math.max(0, count - 1));
  const selected = count > 0 ? subjects[current] : null;

  return (
    <section className="desk-theme desk-root" aria-label={t('desk.title')}>
      <div className="desk-scene" ref={sceneRef}>
        <div className="desk-photos">
          <img className="desk-night" src="/desk/night.jpg" alt="" draggable={false} />
          <img className="desk-day" src="/desk/day.jpg" alt="" draggable={false} />
        </div>
        <DeskClock />
      </div>

      {selected ? (
        <>
          <div className="desk-shelf">
            <div className="desk-shelf-scroll">
              <div className="desk-shelf-track">
                {subjects.map((subject, index) => (
                  <button
                    key={subject.id}
                    type="button"
                    className="desk-spine"
                    aria-pressed={index === current}
                    onClick={() => setPicked(index)}
                    style={
                      {
                        '--h': `${HEIGHTS[index % HEIGHTS.length]}px`,
                        '--w': `${WIDTHS[index % WIDTHS.length]}px`,
                      } as CSSProperties
                    }
                  >
                    <span>{subject.name}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="desk-start"
            onClick={() => startZoom(selected.id, sceneRef.current, settings?.theme ?? 'dark')}
          >
            {t('desk.start', { name: selected.name })}
          </button>
        </>
      ) : (
        <div className="desk-empty">
          <Link to="/learning">{t('desk.empty')}</Link>
        </div>
      )}
    </section>
  );
}
