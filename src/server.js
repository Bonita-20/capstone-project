import { loadConfig } from './config.js';
import { createApp } from './http/app.js';

const config = loadConfig();
const { server } = createApp();

server.listen(config.port, () => {
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : config.port;
  console.log(`Event Ticketing server running at http://localhost:${port}`);
});
