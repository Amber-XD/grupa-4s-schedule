import { createAppServer } from './src/app.js';

const PORT = Number(process.env.PORT || 3000);
const server = createAppServer();

server.listen(PORT, () => {
  console.log(`Grupa 4S server running at http://localhost:${PORT}`);
});
