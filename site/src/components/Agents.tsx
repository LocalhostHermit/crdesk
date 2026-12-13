import { useRef, useState } from 'react';
import { AGENTS, GUIDE_PROMPT, OTHER_LOGO } from '../agents';
import { copyText, selectText } from '../copy';

const CopyIcon = () => (
  <svg className="ic" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
);

/** One row: clicking it copies `cmd`. */
function Row({ cmd, name, shown, mark, prompt }: { cmd: string; name: string; shown: string; mark: React.ReactNode; prompt?: boolean }) {
  const [did, setDid] = useState('');
  const code = useRef<HTMLElement>(null);
  const timer = useRef(0);
  const copy = async () => {
    const ok = await copyText(cmd);
    if (!ok) selectText(code.current);
    setDid(ok ? 'Copied' : 'Press Ctrl+C');
    clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setDid(''), 1600);
  };
  return (
    <li>
      <button className={prompt ? 'agent prompt' : 'agent'} data-cmd={cmd} title={prompt ? cmd : undefined} onClick={copy}>
        {mark}
        <span className="name">{name}</span>
        <code ref={code}>{shown}</code>
        <span className="did" aria-live="polite">{did}</span>
        <CopyIcon />
      </button>
    </li>
  );
}

export function Agents() {
  return (
    <section>
      <h2>Set up your agent</h2>
      <p className="sub">crdesk writes each review to a structured file in your repo. Any agent that can read a file and run a command can use it. No API, no SDK, no lock-in to one agent.</p>
      <ul className="agents" aria-label="Commands to set up each agent. Click one to copy it.">
        {AGENTS.map((a) => {
          const cmd = `crdesk install ${a.id}`;
          const mark = a.logo
            ? <span className="mark logo" aria-hidden="true" style={{ maskImage: `url("${a.logo}")`, color: a.color }} />
            : <span className="mark" aria-hidden="true">{a.letter}</span>;
          return <Row key={a.id} cmd={cmd} name={a.name} shown={cmd} mark={mark} />;
        })}
        <Row
          prompt
          cmd={GUIDE_PROMPT}
          name="Any other agent"
          shown="A prompt to read the guide"
          mark={<span className="mark logo plain" aria-hidden="true" style={{ maskImage: `url("${OTHER_LOGO}")` }} />}
        />
      </ul>
    </section>
  );
}
