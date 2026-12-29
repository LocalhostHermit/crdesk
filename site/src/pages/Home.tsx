import { Agents } from '../components/Agents';
import { Features } from '../components/Features';
import { Hub } from '../components/Hub';
import { Install } from '../components/Install';
import { Layout } from '../components/Layout';

export function Home() {
  return (
    <Layout>
      <div className="hero">
        <h1>Local code review hub for your coding agent.</h1>
        <p className="lede">Change requests from its commits, reviewed in your browser.<span className="lede-2">Open source, local, and works with any agent.</span></p>
        <Install />
      </div>
      <Features />
      <Hub />
      <Agents />
    </Layout>
  );
}
