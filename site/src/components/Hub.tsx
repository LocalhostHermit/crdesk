const POINTS = [
  { title: 'Every repo on one page', text: 'The home page lists the change requests of every repo the hub serves, each with its state.' },
  { title: 'Agents work side by side', text: 'Several agents or sessions can each put up CRs at once. Each one hears your decision on its own CRs the moment you make it.' },
  { title: 'Reviews that last', text: 'CRs, comments and revisions are saved in the repo, so they survive restarts. CRs can build on each other as a stack.' },
  { title: 'More than a diff', text: 'Each CR has a chat with its agent and a preview of the app it changes, next to the code.' },
];

/** Why crdesk runs as a hub, not one server per diff. */
export function Hub() {
  return (
    <section>
      <h2>One hub for all your reviews</h2>
      <p className="sub">Most diff review tools start a server for one diff and stop when you close it. crdesk runs one hub in the background that holds every review, for every repo and every agent.</p>
      <ul className="hubpoints">
        {POINTS.map((p) => (
          <li key={p.title}><h3>{p.title}</h3><p>{p.text}</p></li>
        ))}
      </ul>
    </section>
  );
}
