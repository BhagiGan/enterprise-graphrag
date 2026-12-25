import dotenv from "dotenv";
import { createApp } from "./server/app.js";

dotenv.config();

const port = Number(process.env.PORT || 3001);
const app = createApp();

app.listen(port, () => {
  console.log(`Enterprise GraphRAG API listening on http://localhost:${port}`);
});
