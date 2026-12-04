import { rmSync } from "node:fs";
import path from "node:path";

const dir = process.env.PGLITE_DIR ?? path.join(process.cwd(), ".data");
rmSync(dir, { recursive: true, force: true });
console.log(`Removed ${dir}. Run npm run seed to recreate demo data.`);