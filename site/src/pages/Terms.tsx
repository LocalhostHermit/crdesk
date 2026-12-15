import { Layout } from '../components/Layout';

export function Terms() {
  return (
    <Layout main="legal">
      <p className="label">Legal</p>
      <h1>Terms of Service</h1>
      <p className="updated">Last updated: December 2026</p>

      <h2>What crdesk is</h2>
      <p>crdesk is an MIT-licensed open-source tool for reviewing your coding agent's commits as change requests. It runs on your computer and opens the review in your browser. This website describes it and shows how to install it; there is no hosted service and no account.</p>

      <h2>Who operates this</h2>
      <p>crdesk is run by <a href="https://github.com/localhosthermit">Localhost Hermit</a> as an independent open-source project.</p>

      <h2>Update check</h2>
      <p>While the hub is running, it asks GitHub for the latest release at most once an hour, which sends your IP address to GitHub. There is no setting to turn this off yet.</p>

      <h2>No warranties</h2>
      <p>crdesk is provided "as is", with no guarantee that it works, keeps your review data, or fits any purpose. To the extent the law allows, there is no liability for review data that is lost or corrupted. You decide what to approve and what to push.</p>

      <h2>Changes</h2>
      <p>These terms may change at any time. The "Last updated" date above shows the last change. Significant changes are noted in the <a href="https://github.com/localhosthermit/crdesk/releases">GitHub changelog</a>.</p>

      <h2>Contact</h2>
      <p>Email <a href="mailto:hello@crdesk.dev">hello@crdesk.dev</a>, or open an issue on <a href="https://github.com/localhosthermit/crdesk/issues">GitHub</a>.</p>
  
    </Layout>
  );
}
