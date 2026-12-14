import { Layout } from '../components/Layout';
import { REPO } from '../links';

export function Contact() {
  return (
    <Layout main="legal">
      <h1>Contact</h1>

      <h2>Email</h2>
      <p>For questions, feedback or anything else: <a href="mailto:hello@crdesk.dev">hello@crdesk.dev</a>.</p>

      <h2>Bugs and feature requests</h2>
      <p>Open an issue on <a href={`${REPO}/issues/new/choose`}>GitHub</a>. Search the <a href={`${REPO}/issues`}>existing issues</a> first, in case it's already there.</p>

      <h2>Security problems</h2>
      <p>Report them privately through <a href={`${REPO}/security/advisories/new`}>GitHub</a>, not in a public issue. <a href={`${REPO}/blob/main/SECURITY.md`}>SECURITY.md</a> lists what to include.</p>
    </Layout>
  );
}
