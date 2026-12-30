import "dotenv/config";
import app from "./src/app.js";
import { closeDB } from "./src/config/db.js";
import { env } from "./src/config/env.js";

const server = app.listen(env.port, () => {
  console.log(`Bechedaw.com API running on http://localhost:${env.port}`);
});

const shutdown = (signal) => {
  console.log(`Received ${signal}, shutting down gracefully...`);
  server.close(async () => {
    try {
      await closeDB();
      process.exitCode = 0;
    } catch (error) {
      console.error("Database shutdown failed:", error);
      process.exitCode = 1;
    }
  });
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
