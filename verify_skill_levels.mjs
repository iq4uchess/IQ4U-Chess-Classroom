
import { Worker } from "worker_threads";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const STOCKFISH_PATH = path.join(__dirname, "node_modules/stockfish/src/stockfish-17.1-asm-341ff22.js");

console.log(`[INFO] Using Stockfish worker at: ${STOCKFISH_PATH}`);

function runDiagnostics() {
  return new Promise((resolve, reject) => {
    console.log("[INFO] Creating worker...");
    const worker = new Worker(STOCKFISH_PATH);
    
    const timeout = setTimeout(() => {
        console.error("[ERROR] Test failed due to timeout.");
        reject(new Error(`Timeout: Worker did not produce a 'bestmove' response in time.`));
        worker.terminate();
    }, 10000); // 10 second timeout

    worker.on("message", (line) => {
      console.log(`[WORKER] ${line}`);
      if (typeof line !== "string") return;

      if (line.startsWith("uciok")) {
        console.log("[INFO] UCI OK. Sending isready...");
        worker.postMessage("isready");
        return;
      }

      if (line.startsWith("readyok")) {
        console.log("[INFO] Ready OK. Starting search...");
        worker.postMessage("setoption name Skill Level value 20");
        worker.postMessage("ucinewgame");
        worker.postMessage("position fen rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1");
        worker.postMessage("go movetime 2800");
        return;
      }

      if (line.startsWith("bestmove")) {
        console.log("[SUCCESS] Received bestmove. Test complete.");
        clearTimeout(timeout);
        worker.terminate();
        resolve();
      }
    });
    
    worker.on('error', (err) => {
        console.error(`[WORKER ERROR] ${err}`);
        clearTimeout(timeout);
        reject(err);
    });

    worker.on('exit', (code) => {
        if (code !== 0) {
            console.error(`[WORKER EXIT] Worker stopped with exit code ${code}`);
        }
    });

    console.log("[INFO] Sending initial 'uci' command...");
    worker.postMessage("uci");
  });
}

runDiagnostics().catch(err => {
    console.error("[FINAL ERROR]", err.message);
    process.exit(1);
});
