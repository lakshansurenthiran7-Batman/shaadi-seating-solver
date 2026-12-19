// Chooses the back end: AWS when this site runs on AWS Amplify, otherwise the Claude artifact's own database.
import { start } from './main';

start(async () => {
  const onAws = await fetch('./amplify_outputs.json', { cache: 'no-store' }).then((r) => r.ok && (r.headers.get('content-type') ?? '').includes('json')).catch(() => false);
  if (onAws) { const { awsStore } = await import('./aws-store'); return awsStore(); }
  const { artifactStore } = await import('./art-store'); return artifactStore();
});
