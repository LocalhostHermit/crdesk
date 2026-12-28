import { Layout } from '../components/Layout';

export function Privacy() {
  return (
    <Layout main="legal">
      <p className="label">Legal</p>
      <h1>Privacy Policy</h1>
      <p className="updated">Last updated: December 2026</p>

      <h2>Who operates this</h2>
      <p>crdesk is run by <a href="https://github.com/localhosthermit">LocalhostHermit</a> as an independent open-source project. crdesk has no accounts, and your code and reviews are never sent to the project. The only thing the app sends the project is the daily ping that counts active installs, below.</p>

      <h2>Local use</h2>
      <p>Everything crdesk saves stays in local files:</p>
      <ul>
        <li>In each repository you review: change requests, descriptions, walkthroughs, comments and decisions in a <code>.crdesk</code> folder, which crdesk keeps out of git, and hidden git refs under <code>refs/crdesk/</code>, which crdesk never pushes.</li>
        <li>In your home folder: the hub's list of repositories, its log and the install id in <code>~/.local/state/crdesk</code>, and page settings in <code>~/.config/diffx/settings.json</code>.</li>
      </ul>
      <p>Deleting these removes everything crdesk stored. The hub listens on 127.0.0.1, so only your computer can open it, unless you start it with <code>crdesk up --tailnet</code> to share it with the devices on your Tailscale network.</p>

      <h2>Update check</h2>
      <p>While the hub is running, it asks GitHub for the latest crdesk release at most once an hour, through the <code>gh</code> command if you have it or api.github.com otherwise. The request includes your IP address. Nothing about your repositories or reviews is sent. <a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement">GitHub's privacy policy</a> governs that data. There is no setting to turn this off yet.</p>

      <h2>Active installs</h2>
      <p>While the hub is running, it sends one ping a day to <code>crdesk.dev/api/ping</code>, so the project can count how many installs are in use, on which versions and systems. It holds:</p>
      <ul>
        <li>a random id, which crdesk.dev gives your install on its first ping and crdesk saves in <code>~/.local/state/crdesk/telemetry.json</code> (the first ping has no id);</li>
        <li>the crdesk version;</li>
        <li>the operating system (Linux, macOS or Windows) and CPU type (x86-64 or ARM64).</li>
      </ul>
      <p>Nothing about your repositories, code, reviews, user name or computer is sent. The project keeps one record per id: those three values, and the first and last day it pinged. It doesn't store IP addresses or request logs. Records are kept, so the project can see installs over time; the id can't be tied to you.</p>
      <p>The ping is served by <a href="https://www.cloudflare.com/privacypolicy/">Cloudflare</a>, which sees your IP address while it delivers the request, as any web host does.</p>
      <p>To turn it off, run <code>crdesk telemetry off</code>, or set <code>DO_NOT_TRACK=1</code> or <code>CRDESK_NO_TELEMETRY=1</code>. It's also off when <code>CI</code> is set. <code>crdesk uninstall</code> deletes the id. <code>crdesk up</code> says all this once, the first time it runs.</p>

      <h2>Website analytics</h2>
      <p>This website counts visits with <a href="https://www.goatcounter.com/help/privacy">GoatCounter</a> and <a href="https://www.cloudflare.com/web-analytics/">Cloudflare Web Analytics</a>. Neither sets cookies or follows you across other sites. They record the page you open, the site that linked you here, your browser, screen size and country. GoatCounter doesn't store IP addresses.</p>
      <p>The site is also registered in <a href="https://policies.google.com/privacy">Google Search Console</a>, which shows how it appears in Google search results. It collects nothing from visitors to this site.</p>
      <p>If you pick a theme, the choice is saved in your browser and never sent anywhere.</p>

      <h2>Other third-party services</h2>
      <p>No advertising trackers. These services are involved only when you use them:</p>
      <ul>
        <li>GoatCounter and Cloudflare count visits to this website, and Cloudflare serves the daily ping, as described above.</li>
        <li>GitHub hosts this website on GitHub Pages and serves the downloads for the install script, <code>crdesk update</code> and Homebrew. GitHub may log visitors' IP addresses; <a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement">GitHub's privacy policy</a> applies.</li>
        <li>Tailscale carries the connection when you share the hub with <code>--tailnet</code>; <a href="https://tailscale.com/privacy-policy">Tailscale's privacy policy</a> applies.</li>
        <li>Your coding agent reads the review files and your code. crdesk sends nothing to its provider; what the agent sends is covered by that agent's privacy policy.</li>
      </ul>

      <h2>Contact</h2>
      <p>Email <a href="mailto:hello@crdesk.dev">hello@crdesk.dev</a>, or open an issue on <a href="https://github.com/localhosthermit/crdesk/issues">GitHub</a>.</p>
  
    </Layout>
  );
}
