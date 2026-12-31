import { useEffect, useState } from 'react';
import { useI18n } from '../lib/i18n';

const SEG: Record<string, string> = {
  a: 'M2 0H11',
  b: 'M13 2V11',
  c: 'M13 15V24',
  d: 'M2 26H11',
  e: 'M0 15V24',
  f: 'M0 2V11',
  g: 'M2 13H11',
};
const NUM = ['abcdef', 'bc', 'abged', 'abgcd', 'fgbc', 'afgcd', 'afgedc', 'abc', 'abcdefg', 'abfgcd'];
const POS_X = [578, 596, 621, 639];

function timeText(): string {
  const d = new Date();
  return String(d.getHours()).padStart(2, '0') + String(d.getMinutes()).padStart(2, '0');
}

/** Live LCD clock drawn over the clock in the desk photo (photo coordinates: 668x670). */
export default function DeskClock() {
  const { t } = useI18n();
  const [clock, setClock] = useState(() => ({ text: timeText(), changes: [0, 0, 0, 0] }));

  useEffect(() => {
    const tick = () => {
      setClock((prev) => {
        const text = timeText();
        if (text === prev.text) return prev;
        return { text, changes: prev.changes.map((n, i) => (text[i] !== prev.text[i] ? n + 1 : n)) };
      });
    };
    tick();
    const interval = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  const label = `${clock.text.slice(0, 2)}:${clock.text.slice(2)}`;

  return (
    <svg className="desk-clock" viewBox="0 0 668 670" role="img" aria-label={t('desk.clockLabel', { time: label })}>
      <g transform="rotate(1.2 614 527)">
        <rect x="572" y="508" width="84" height="37" rx="7" />
        <g className="desk-lcd">
          {POS_X.map((x, i) => {
            const digit = clock.text[i];
            const paths = [...NUM[Number(digit)]].map((k) => <path key={k} d={SEG[k]} />);
            return (
              <g key={i} transform={`translate(${x} 513.5)`}>
                <g key={clock.changes[i]} className={clock.changes[i] > 0 ? 'desk-new' : undefined}>
                  {paths}
                </g>
              </g>
            );
          })}
          <circle cx="615" cy="521" r="2.1" />
          <circle cx="615" cy="532" r="2.1" />
        </g>
      </g>
    </svg>
  );
}
