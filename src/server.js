import { loadConfig } from './config.js';
import { createApp } from './http/app.js';
import { createMemoryRepository } from './repositories/memory.js';

const config = loadConfig();
const repo = createMemoryRepository();
const { server } = createApp({ repo });

server.listen(config.port, () => {
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : config.port;
  console.log(`Event Ticketing server running at http://localhost:${port}`);
});
