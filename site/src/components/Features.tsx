import { useEffect, useRef, useState } from 'react';
import { ALL, BETWEEN, BETWEEN_AT, FEATURES, STILL } from '../features';

const BASE = import.meta.env.BASE_URL;

/** The CSS transform that zooms the stage to feature `n` (null: the whole page). */
function frame(n: number | null) {
  if (n === null) return 'none';
  const [x, y, w, h] = FEATURES[n].area;
  const s = Math.min(100 / w, 100 / h, 2.4) * 0.92;
  const half = 50 / s;
  const clamp = (v: number) => Math.min(Math.max(v, half), 100 - half);
  return `translate(50%, 50%) scale(${s}) translate(${-clamp(x + w / 2)}%, ${-clamp(y + h / 2)}%)`;
}

/**
 * The stage and the feature list. Clicking a feature pans and zooms to its area, plays its
 * stretch of the recording and stays there; clicking it again zooms back out. The tour plays the
 * whole recording, following each feature as it comes up.
 */
export function Features() {
  const [cur, setCur] = useState<number | null>(null);     // the feature zoomed to
  const [touring, setTouring] = useState(false);
  const [hud, setHud] = useState({ title: '', text: '' });
  const video = useRef<HTMLVideoElement>(null);
  const bar = useRef<HTMLElement>(null);
  const tick = useRef(0);
  const startTimer = useRef(0);
  const curRef = useRef<number | null>(null);
  const touringRef = useRef(false);
  const shownRef = useRef<number | null | undefined>(undefined);

  const v = () => video.current!;
  const setBar = (pct: number) => { if (bar.current) bar.current.style.width = `${pct}%`; };

  const stopPlaying = () => {
    cancelAnimationFrame(tick.current);
    clearTimeout(startTimer.current);
    v().pause();
  };
  const play = (from: number, onFrame: () => boolean) => {
    stopPlaying();
    v().currentTime = from;
    v().play().catch(() => {});
    const step = () => { if (onFrame()) tick.current = requestAnimationFrame(step); };
    tick.current = requestAnimationFrame(step);
  };
  const zoom = (n: number | null) => { curRef.current = n; setCur(n); };
  const tour = (on: boolean) => { touringRef.current = on; setTouring(on); };

  const showFeature = (n: number) => {
    const f = FEATURES[n];
    setHud({ title: f.title, text: f.caption });
    setBar(0);
    stopPlaying();
    v().currentTime = f.start;
    // Start once the camera has arrived.
    startTimer.current = window.setTimeout(() => play(f.start, () => {
      const t = v().currentTime;
      setBar(Math.min(100, ((t - f.start) / (f.end - f.start)) * 100));
      if (t < f.end && !v().ended) return true;
      v().pause();
      setHud({ title: f.title, text: 'Click it again to see the whole page.' });
      return false;
    }), 700);
  };

  const zoomOut = () => {
    stopPlaying();
    zoom(null);
    v().currentTime = STILL;
  };

  const go = (n: number) => {
    if (touringRef.current) tour(false);
    if (n === curRef.current) return zoomOut();
    zoom(n);
    showFeature(n);
  };

  const playTour = () => {
    if (touringRef.current) { tour(false); return zoomOut(); }
    tour(true);
    zoom(null);
    shownRef.current = undefined;
    const [start, end] = ALL;
    play(start, () => {
      const t = v().currentTime;
      if (t >= end || v().ended) { tour(false); zoomOut(); return false; }
      const i = FEATURES.findIndex((f) => t >= f.start && t < f.end);
      const at = i === -1 ? null : i;
      if (at !== shownRef.current) {
        shownRef.current = at;
        curRef.current = at;
        setCur(at);
        setHud(at === null
          ? { title: '', text: t >= BETWEEN_AT[0] && t < BETWEEN_AT[1] ? BETWEEN : '' }
          : { title: FEATURES[at].title, text: FEATURES[at].caption });
      }
      setBar(((t - start) / (end - start)) * 100);
      return true;
    });
  };

  const replay = () => {
    if (curRef.current !== null && !touringRef.current) showFeature(curRef.current);
    else if (touringRef.current) { tour(false); playTour(); }
  };

  useEffect(() => () => stopPlaying(), []);

  return (
    <>
      <div className="stagewrap">
        <div className={`stage${cur !== null ? ' zoomed' : ''}${touring ? ' touring' : ''}`} id="stage">
          <div className="layer" id="layer" style={{ transform: frame(cur) }}>
            <video
              ref={video}
              id="video"
              src={`${BASE}media/review.mp4`}
              poster={`${BASE}media/review.jpg`}
              muted
              playsInline
              preload="metadata"
              aria-label="A recording of a review in crdesk: the home page, the walkthrough, a comment and the agent's reply, revision 2, the description, the approval and the next CR in the stack."
            />
            {FEATURES.map((f, i) => (
              <button key={f.title} className="pin" style={{ left: `${f.pin[0]}%`, top: `${f.pin[1]}%` }} data-n={i} aria-label={f.pinLabel} onClick={() => go(i)}>{i + 1}</button>
            ))}
          </div>
          <div className="hud" aria-live="polite">
            <span className="t" id="hud-title">{hud.title}</span>
            <span className="s" id="hud-text">{hud.text}</span>
            <span className="bar"><i id="bar" ref={bar} /></span>
            <button id="replay" onClick={replay}>Replay</button>
          </div>
        </div>
        <div className="controls"><button className="tour" id="tour" onClick={playTour}>{touring ? 'Stop the tour' : 'Play the tour'}</button></div>
      </div>

      <ol className="legend">
        {FEATURES.map((f, i) => (
          <li key={f.title}>
            <button data-n={i} aria-pressed={cur === i} onClick={() => go(i)}>
              <span className="n">{i + 1}</span>
              <span><h3>{f.title}</h3><p>{f.text}{f.then && <> <code>{f.then.code}</code> {f.then.text}</>}</p></span>
            </button>
          </li>
        ))}
      </ol>
    </>
  );
}
