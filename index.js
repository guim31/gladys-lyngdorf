// -----------------------------------------------------------------------------
// Entry point: the SDK client, the handlers (src/app.js) registered before
// connect(), a clean shutdown. Everything else lives in src/.
//
// Environment provided by the Gladys supervisor: GLADYS_HOST_API_URL,
// GLADYS_INTEGRATION_TOKEN, GLADYS_INTEGRATION_SELECTOR (read by the SDK).
// -----------------------------------------------------------------------------

import { GladysIntegration, logger } from '@gladysassistant/integration-sdk';
import { createApp } from './src/app.js';

const gladys = new GladysIntegration();
const app = createApp(gladys);

gladys.handleShutdown(async (signal) => {
  logger.info(`Received ${signal}, stopping`);
  app.stop();
});

logger.info('Starting the Lyngdorf integration');
gladys.connect().catch((err) => {
  logger.error(`Initial connection to Gladys failed: ${err.message}`);
  process.exit(1);
});
