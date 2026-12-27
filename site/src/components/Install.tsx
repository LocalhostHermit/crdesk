import { useRef, useState } from 'react';
import { copyText, selectText } from '../copy';

const METHODS = [
  { label: 'Install script', cmd: 'curl -fsSL https://crdesk.dev/install.sh | sh' },
  { label: 'Homebrew', cmd: 'brew install localhosthermit/tap/crdesk' },
  { label: 'Windows', cmd: 'irm https://crdesk.dev/install.ps1 | iex' },
];

/** The install box: each tab swaps the command, and Copy copies the command shown. */
export function Install() {
  const [method, setMethod] = useState(0);
  const [label, setLabel] = useState('Copy');
  const text = useRef<HTMLSpanElement>(null);
  const timer = useRef(0);
  const copy = async () => {
    const ok = await copyText(METHODS[method].cmd);
    if (!ok) selectText(text.current);
    setLabel(ok ? 'Copied' : 'Press Ctrl+C');
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setLabel('Copy'), 1600);
  };
  return (
    <div className="install">
      <div className="tabs" role="tablist" aria-label="How to install">
        {METHODS.map((m, i) => (
          <button key={m.label} role="tab" aria-selected={i === method} onClick={() => setMethod(i)}>{m.label}</button>
        ))}
      </div>
      <div className="cmd">
        <code><span className="p">$ </span><span className="cmdtext" ref={text}>{METHODS[method].cmd}</span></code>
        <button className="copy" onClick={copy}>{label}</button>
      </div>
      <p className="after">macOS, Linux and Windows, on x86-64 or ARM64.</p>
    </div>
  );
}
