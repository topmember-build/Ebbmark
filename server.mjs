// Ebbmark local server. No dependencies.
import { createServer } from "node:http";
import handler from "./app.mjs";

const PORT = process.env.PORT || 3000;
const HOST = process.env.HOST || "127.0.0.1";
createServer(handler).listen(PORT, HOST, () => console.log(`Ebbmark on http://localhost:${PORT}`));
